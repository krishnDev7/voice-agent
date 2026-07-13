import asyncio
import datetime
import json
import logging
import httpx
import config.settings as settings
from services.agent_config import AgentConfig

logger = logging.getLogger(__name__)


async def _post_call_session(payload: dict) -> None:
    """POST call session to management-api. Failures are logged and swallowed."""
    url = f"{settings.MANAGEMENT_API_URL}/calls"
    headers = {
        "Content-Type": "application/json",
        "x-api-key": settings.SUPER_ADMIN_API_KEY,
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            logger.info(f"Call session flushed: {resp.json().get('data', {}).get('id', '?')}")
    except Exception as e:
        logger.error(f"Failed to flush call session: {e}")


def flush_call_session(
    session,
    config: AgentConfig,
    metadata: dict,
    outcome: str,
    language: str,
) -> None:
    """
    Non-blocking: collects transcript + metrics from session and schedules a POST.
    Must be called before session.aclose().

    outcome: one of COMPLETED | USER_ABANDONED | AGENT_ERROR | UNKNOWN
    """
    try:
        transcript = []
        tool_calls = metadata.get("toolCalls", [])
        latency_metrics = metadata.get("latencyMetrics", [])

        # Collect transcript from session history
        history = getattr(session, "history", None)
        if history is not None:
            items = getattr(history, "items", None) or []
            for item in items:
                role = getattr(item, "role", None)
                content = getattr(item, "content", None)
                created_at = getattr(item, "created_at", None)
                if role and content:
                    timestamp = (
                        created_at.isoformat() if hasattr(created_at, "isoformat")
                        else datetime.datetime.utcnow().isoformat()
                    )
                    transcript.append({
                        "role": str(role),
                        "text": str(content),
                        "timestamp": timestamp,
                    })

        ended_at = datetime.datetime.utcnow().isoformat()
        started_at = metadata.get("startedAt", ended_at)

        # Compute duration
        try:
            start = datetime.datetime.fromisoformat(started_at.replace("Z", "+00:00"))
            end = datetime.datetime.fromisoformat(ended_at.replace("Z", "+00:00"))
            duration_seconds = int((end - start).total_seconds())
        except Exception:
            duration_seconds = None

        payload = {
            "agentId": config.id,
            "organizationId": config.organization_id,
            "phoneNumber": metadata.get("phoneNumber"),
            "channel": metadata.get("channel", "telephony"),
            "language": language,
            "startedAt": started_at,
            "endedAt": ended_at,
            "durationSeconds": duration_seconds,
            "outcome": outcome,
            "transcript": transcript,
            "toolCalls": tool_calls,
            "latencyMetrics": latency_metrics,
            "estimatedTokens": metadata.get("totalTokens"),
            "estimatedCostUsd": metadata.get("totalCostUsd"),
        }

        # Fire-and-forget — do NOT await here
        asyncio.create_task(_post_call_session(payload))

    except Exception as e:
        logger.error(f"flush_call_session setup failed: {e}")
