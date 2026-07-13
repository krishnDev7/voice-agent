import logging
from dataclasses import dataclass, field
from typing import Any, Optional
import httpx
import config.settings as settings

logger = logging.getLogger(__name__)


@dataclass
class FlowiseTool:
    name: str
    description: str
    flow_id: str
    param_schema: dict = field(default_factory=dict)


@dataclass
class AgentConfig:
    id: str
    organization_id: str
    name: str
    status: str
    persona_name: str
    base_prompt: str
    default_language: str
    supported_languages: list[str]
    llm_provider: str           # GOOGLE_GEMINI | OPENAI | AZURE_OPENAI | GROQ | MISTRAL
    llm_model: str
    stt_provider: str           # SARVAM | DEEPGRAM | AZURE_SPEECH
    stt_model: Optional[str]
    tts_provider: str           # SARVAM | ELEVENLABS | AZURE_TTS
    tts_voice: str
    tools: list[FlowiseTool]
    context_keys: list[str]
    flowise_url: str            # org-specific override or global fallback


async def fetch_agent_config(agent_id: str) -> Optional[AgentConfig]:
    """Fetch AgentConfig from management API. Returns None on any failure."""
    url = f"{settings.MANAGEMENT_API_URL}/agents/{agent_id}"
    headers = {"x-api-key": settings.SUPER_ADMIN_API_KEY}

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            payload = resp.json()
    except httpx.HTTPStatusError as e:
        logger.error(f"Failed to fetch agent config (status={e.response.status_code}): {e}")
        return None
    except Exception as e:
        logger.error(f"Failed to fetch agent config: {e}")
        return None

    data = payload.get("data")
    if not isinstance(data, dict):
        logger.error("Agent config response missing 'data' field")
        return None

    raw_tools = data.get("tools", []) or []
    tools = [
        FlowiseTool(
            name=t.get("name", ""),
            description=t.get("description", ""),
            flow_id=t.get("flowId", ""),
            param_schema=t.get("paramSchema", {}),
        )
        for t in raw_tools
        if t.get("flowId")
    ]

    flowise_url = (
        data.get("flowiseUrl")
        or settings.FLOWISE_URL
        or ""
    )

    return AgentConfig(
        id=data["id"],
        organization_id=data["organizationId"],
        name=data["name"],
        status=data.get("status", "INACTIVE"),
        persona_name=data.get("personaName", "Assistant"),
        base_prompt=data.get("basePrompt", ""),
        default_language=data.get("defaultLanguage", "en-IN"),
        supported_languages=data.get("supportedLanguages", ["en-IN"]),
        llm_provider=data.get("llmProvider", "GOOGLE_GEMINI"),
        llm_model=data.get("llmModel", "gemini-2.5-flash"),
        stt_provider=data.get("sttProvider", "SARVAM"),
        stt_model=data.get("sttModel"),
        tts_provider=data.get("ttsProvider", "SARVAM"),
        tts_voice=data.get("ttsVoice", "anushka"),
        tools=tools,
        context_keys=data.get("contextKeys", []),
        flowise_url=flowise_url,
    )
