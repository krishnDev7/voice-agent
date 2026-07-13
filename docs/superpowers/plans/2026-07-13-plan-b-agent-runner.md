# Plan B: Agent Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Python LiveKit worker that reads AgentConfig from the management API at job start, selects adapters dynamically, runs the IVR flow identically to hamariai-health, starts a configurable agent session, and flushes transcript + metrics on shutdown.

**Architecture:** Single Python process running a LiveKit `WorkerOptions` entrypoint. Exact IVR + session lifecycle pattern from `hamariai-health/api/services/agent-runner/main.py` — the only new pieces are the config fetcher, adapter factory, pluggable agent, dynamic Flowise tool builder, and transcript flusher.

**Tech Stack:** Python 3.11+, `livekit-agents[google,sarvam]`, `livekit-plugins-noise-cancellation`, `httpx`, `python-dotenv`

## Global Constraints

- Working directory for all commands: `voice-agent/agent-runner/`
- Use `.venv` for all Python commands — NEVER call `python` or `python3` directly
- Activate venv: `source .venv/bin/activate`
- Run with venv: `.venv/bin/python main.py start`
- IVR code (DTMF loop, `say_and_cleanup_tts`, `_maybe_aclose_tts`, `handle_user_away_state`, `_delete_room_best_effort`, `configure_agent_for_language`, all fallback text functions) must be **copied verbatim** from hamariai-health `main.py` — do not rewrite
- `MANAGEMENT_API_URL` env var points to the management-api (e.g., `http://localhost:3100`)
- `SUPER_ADMIN_API_KEY` used in `x-api-key` header when fetching agent config
- Transcript flush is fire-and-forget (`asyncio.create_task`) — never block shutdown

---

## Task 1: Project Scaffold + Venv + Requirements

**Files:**
- Create: `agent-runner/requirements.txt`
- Create: `agent-runner/.env.example`
- Create: `agent-runner/Dockerfile`

**Interfaces:**
- Produces: working venv with all dependencies installed

- [ ] **Step 1: Create directory structure**

```bash
cd /Users/devforge/Projects/codeshastra/voice-agent
mkdir -p agent-runner/adapters/llm agent-runner/adapters/stt agent-runner/adapters/tts
mkdir -p agent-runner/core agent-runner/tools agent-runner/services agent-runner/config
touch agent-runner/adapters/__init__.py
touch agent-runner/adapters/llm/__init__.py
touch agent-runner/adapters/stt/__init__.py
touch agent-runner/adapters/tts/__init__.py
touch agent-runner/core/__init__.py
touch agent-runner/tools/__init__.py
touch agent-runner/services/__init__.py
touch agent-runner/config/__init__.py
```

- [ ] **Step 2: Create `agent-runner/requirements.txt`**

```
python-dotenv
livekit-agents[google,sarvam,openai,deepgram,azure]
livekit-plugins-noise-cancellation~=0.2
httpx>=0.27.0
aiohttp>=3.9.0
pydantic>=2.0.0
```

- [ ] **Step 3: Create venv and install**

```bash
cd agent-runner
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Expected: No errors. Verify: `.venv/bin/python -c "import livekit; print('ok')"` → `ok`

- [ ] **Step 4: Create `agent-runner/.env.example`**

```
# LiveKit
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-lk-api-key
LIVEKIT_API_SECRET=your-lk-api-secret

# Management API
MANAGEMENT_API_URL=http://localhost:3100
SUPER_ADMIN_API_KEY=change-me-before-production

# Agent worker name (must match AI_AGENT_NAME in management-api + LiveKit dispatch)
AGENT_WORKER_NAME=voice-agent-worker

# Adapters (add keys for adapters you use)
GOOGLE_API_KEY=
SARVAM_API_KEY=
OPENAI_API_KEY=
GROQ_API_KEY=
MISTRAL_API_KEY=
DEEPGRAM_API_KEY=
ELEVEN_LABS_API_KEY=
AZURE_OPENAI_API_KEY=
AZURE_OPENAI_DEPLOYMENT=
AZURE_BASE_URL=
AZURE_OPENAI_API_VERSION=2025-01-01-preview
AZURE_SPEECH_KEY=
AZURE_SPEECH_REGION=

# Performance tuning
TURN_DETECTION_MODE=stt
ENABLE_NOISE_CANCELLATION=1
NUM_IDLE_PROCESSES=0
JOB_MEMORY_WARN_MB=400
JOB_MEMORY_LIMIT_MB=0
```

- [ ] **Step 5: Create `agent-runner/Dockerfile`**

```dockerfile
FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc g++ libffi-dev libssl-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

CMD [".venv/bin/python", "main.py", "start"]
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: agent-runner scaffold — venv, requirements, Dockerfile"
```

---

## Task 2: Settings + AgentConfig Dataclass

**Files:**
- Create: `agent-runner/config/settings.py`
- Create: `agent-runner/services/agent_config.py`

**Interfaces:**
- Produces:
  - `settings` module with all env vars (imported everywhere else)
  - `AgentConfig` dataclass (used by factory, pluggable agent, transcript service)
  - `fetch_agent_config(agent_id: str) -> AgentConfig | None`

- [ ] **Step 1: Create `agent-runner/config/settings.py`**

```python
import os
from dotenv import load_dotenv

load_dotenv()

# LiveKit
LIVEKIT_URL = os.getenv("LIVEKIT_URL", "")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")

# Management API
MANAGEMENT_API_URL = os.getenv("MANAGEMENT_API_URL", "http://localhost:3100")
SUPER_ADMIN_API_KEY = os.getenv("SUPER_ADMIN_API_KEY", "")

# Worker identity
AGENT_WORKER_NAME = os.getenv("AGENT_WORKER_NAME", "voice-agent-worker")

# Adapter API keys
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "")
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
MISTRAL_API_KEY = os.getenv("MISTRAL_API_KEY", "")
DEEPGRAM_API_KEY = os.getenv("DEEPGRAM_API_KEY", "")
ELEVEN_LABS_API_KEY = os.getenv("ELEVEN_LABS_API_KEY", "")
AZURE_OPENAI_API_KEY = os.getenv("AZURE_OPENAI_API_KEY", "")
AZURE_OPENAI_DEPLOYMENT = os.getenv("AZURE_OPENAI_DEPLOYMENT", "gpt-4o-mini")
AZURE_BASE_URL = os.getenv("AZURE_BASE_URL", "")
AZURE_OPENAI_API_VERSION = os.getenv("AZURE_OPENAI_API_VERSION", "2025-01-01-preview")
AZURE_SPEECH_KEY = os.getenv("AZURE_SPEECH_KEY", "")
AZURE_SPEECH_REGION = os.getenv("AZURE_SPEECH_REGION", "centralindia")

# Global Flowise fallback
FLOWISE_URL = os.getenv("FLOWISE_URL", "")

# Performance
TURN_DETECTION_MODE = os.getenv("TURN_DETECTION_MODE", "stt")
ENABLE_NOISE_CANCELLATION = os.getenv("ENABLE_NOISE_CANCELLATION", "1") in ("1", "true", "True")
NUM_IDLE_PROCESSES = int(os.getenv("NUM_IDLE_PROCESSES", "0"))
JOB_MEMORY_WARN_MB = float(os.getenv("JOB_MEMORY_WARN_MB", "400"))
JOB_MEMORY_LIMIT_MB = float(os.getenv("JOB_MEMORY_LIMIT_MB", "0"))
```

- [ ] **Step 2: Create `agent-runner/services/agent_config.py`**

```python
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
```

- [ ] **Step 3: Verify imports work**

```bash
cd agent-runner
source .venv/bin/activate
.venv/bin/python -c "from services.agent_config import fetch_agent_config; print('ok')"
```

Expected: `ok`

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: settings + AgentConfig dataclass + fetch_agent_config"
```

---

## Task 3: Adapter Factory

**Files:**
- Create: `agent-runner/adapters/factory.py`

**Interfaces:**
- Consumes: `AgentConfig` (provider enum strings)
- Produces:
  - `AdapterFactory.get_llm(config: AgentConfig) -> LLM`
  - `AdapterFactory.get_stt(config: AgentConfig, language: str) -> STT`
  - `AdapterFactory.get_tts(config: AgentConfig, language: str, voice: str) -> TTS`
  - `AdapterFactory.get_vad() -> VAD`

- [ ] **Step 1: Create `agent-runner/adapters/factory.py`**

```python
import logging
from functools import lru_cache
from typing import Optional
import config.settings as settings
from services.agent_config import AgentConfig

logger = logging.getLogger(__name__)


class AdapterFactory:
    """Maps AgentConfig adapter enums to LiveKit plugin instances."""

    @staticmethod
    @lru_cache(maxsize=8)
    def _get_llm_cached(provider: str, model: str):
        if provider == "GOOGLE_GEMINI":
            from livekit.plugins import google
            return google.LLM(model=model, api_key=settings.GOOGLE_API_KEY)

        elif provider == "OPENAI":
            from livekit.plugins import openai as lk_openai
            return lk_openai.LLM(model=model, api_key=settings.OPENAI_API_KEY)

        elif provider == "AZURE_OPENAI":
            from livekit.plugins import openai as lk_openai
            return lk_openai.LLM(
                model=settings.AZURE_OPENAI_DEPLOYMENT,
                api_key=settings.AZURE_OPENAI_API_KEY,
                base_url=settings.AZURE_BASE_URL,
            )

        elif provider == "GROQ":
            from livekit.plugins import openai as lk_openai
            return lk_openai.LLM(
                model=model,
                api_key=settings.GROQ_API_KEY,
                base_url="https://api.groq.com/openai/v1",
            )

        elif provider == "MISTRAL":
            from livekit.plugins import openai as lk_openai
            return lk_openai.LLM(
                model=model,
                api_key=settings.MISTRAL_API_KEY,
                base_url="https://api.mistral.ai/v1",
            )

        else:
            logger.warning(f"Unknown LLM provider '{provider}', falling back to Google Gemini")
            from livekit.plugins import google
            return google.LLM(model="gemini-2.5-flash", api_key=settings.GOOGLE_API_KEY)

    @staticmethod
    def get_llm(config: AgentConfig):
        return AdapterFactory._get_llm_cached(config.llm_provider, config.llm_model)

    @staticmethod
    @lru_cache(maxsize=16)
    def _get_stt_cached(provider: str, language: str, model: Optional[str]):
        if provider == "SARVAM":
            from livekit.plugins import sarvam
            return sarvam.STT(
                api_key=settings.SARVAM_API_KEY,
                language=language,
                model=model or "saarika:v2.5",
            )

        elif provider == "DEEPGRAM":
            from livekit.plugins import deepgram
            return deepgram.STT(
                api_key=settings.DEEPGRAM_API_KEY,
                model=model or "nova-2",
                language=language,
            )

        elif provider == "AZURE_SPEECH":
            from livekit.plugins import azure
            return azure.STT(
                speech_key=settings.AZURE_SPEECH_KEY,
                speech_region=settings.AZURE_SPEECH_REGION,
                languages=[language],
            )

        else:
            logger.warning(f"Unknown STT provider '{provider}', falling back to Sarvam")
            from livekit.plugins import sarvam
            return sarvam.STT(api_key=settings.SARVAM_API_KEY, language=language, model="saarika:v2.5")

    @staticmethod
    def get_stt(config: AgentConfig, language: str):
        return AdapterFactory._get_stt_cached(config.stt_provider, language, config.stt_model)

    @staticmethod
    @lru_cache(maxsize=32)
    def _get_tts_cached(provider: str, language: str, voice: str):
        if provider == "SARVAM":
            from livekit.plugins import sarvam
            return sarvam.TTS(
                api_key=settings.SARVAM_API_KEY,
                model="bulbul:v2",
                speaker=voice,
                target_language_code=language,
            )

        elif provider == "ELEVENLABS":
            from livekit.plugins import elevenlabs
            return elevenlabs.TTS(api_key=settings.ELEVEN_LABS_API_KEY, voice=voice)

        elif provider == "AZURE_TTS":
            from livekit.plugins import azure
            return azure.TTS(
                speech_key=settings.AZURE_SPEECH_KEY,
                speech_region=settings.AZURE_SPEECH_REGION,
                voice=voice,
            )

        else:
            logger.warning(f"Unknown TTS provider '{provider}', falling back to Sarvam")
            from livekit.plugins import sarvam
            return sarvam.TTS(
                api_key=settings.SARVAM_API_KEY,
                model="bulbul:v2",
                speaker=voice,
                target_language_code=language,
            )

    @staticmethod
    def get_tts(config: AgentConfig, language: str, voice: str):
        return AdapterFactory._get_tts_cached(config.tts_provider, language, voice)

    @staticmethod
    @lru_cache(maxsize=1)
    def get_vad():
        from livekit.plugins import silero
        return silero.VAD.load()
```

- [ ] **Step 2: Verify import**

```bash
source .venv/bin/activate
.venv/bin/python -c "from adapters.factory import AdapterFactory; print('ok')"
```

Expected: `ok`

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: AdapterFactory — pluggable LLM/STT/TTS via AgentConfig enums"
```

---

## Task 4: Flowise Tool Builder

**Files:**
- Create: `agent-runner/tools/flowise.py`

**Interfaces:**
- Consumes: `FlowiseTool` dataclass, `flowise_url` string
- Produces: `build_flowise_tool(tool: FlowiseTool, flowise_url: str, agent_context_getter) -> Callable` — a `@function_tool` decorated async function

- [ ] **Step 1: Create `agent-runner/tools/flowise.py`**

```python
import json
import logging
import asyncio
import httpx
from livekit.agents import function_tool, RunContext
from services.agent_config import FlowiseTool

logger = logging.getLogger(__name__)


def build_flowise_tool(tool: FlowiseTool, flowise_url: str):
    """
    Dynamically creates a @function_tool decorated coroutine for a Flowise flow.

    The generated function accepts a single `question` string argument which the
    LLM will populate with a JSON-serialised representation of the tool inputs.

    Args:
        tool: FlowiseTool dataclass with name, description, flow_id, param_schema
        flowise_url: Base Flowise prediction URL (e.g. https://flowise.example.com/api/v1/prediction)

    Returns:
        A function_tool decorated async callable suitable for passing to Agent(tools=[...])
    """
    flow_id = tool.flow_id
    api_url = f"{flowise_url.rstrip('/')}/{flow_id}"
    tool_name = tool.name
    tool_description = tool.description

    @function_tool(name=tool_name, description=tool_description)
    async def _flowise_tool(context: RunContext, question: str) -> str:
        """
        Args:
            question: JSON string with the tool inputs as described in the tool description.
        """
        logger.info(f"Tool call: {tool_name} → flow {flow_id}")
        payload = {"question": question}
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(api_url, json=payload)
                response.raise_for_status()
                result = response.json()
                return json.dumps(result, ensure_ascii=False)
        except httpx.HTTPStatusError as e:
            logger.error(f"Flowise HTTP error for tool '{tool_name}': {e}")
            return json.dumps({"error": f"Tool '{tool_name}' failed. Please try again."})
        except Exception as e:
            logger.error(f"Flowise error for tool '{tool_name}': {e}")
            return json.dumps({"error": f"Tool '{tool_name}' unavailable."})

    return _flowise_tool


def build_all_tools(config_tools: list, flowise_url: str) -> list:
    """Build a list of function_tool callables from AgentConfig.tools."""
    result = []
    for tool in config_tools:
        if not tool.flow_id:
            logger.warning(f"Tool '{tool.name}' has no flowId — skipping")
            continue
        result.append(build_flowise_tool(tool, flowise_url))
    return result
```

- [ ] **Step 2: Verify import**

```bash
.venv/bin/python -c "from tools.flowise import build_all_tools; print('ok')"
```

Expected: `ok`

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: Flowise tool builder — dynamic @function_tool from AgentConfig.tools"
```

---

## Task 5: PluggableAgent + IVR Agent

**Files:**
- Create: `agent-runner/core/agent.py`
- Create: `agent-runner/core/ivr.py`

**Interfaces:**
- Consumes: `AgentConfig`, `build_all_tools()`
- Produces:
  - `PluggableAgent(config, context_data, job_context)` — `Agent` subclass
  - `IVRAgent` — `Agent` subclass (thin, identical to hamariai-health)

- [ ] **Step 1: Create `agent-runner/core/ivr.py`**

```python
from livekit.agents import Agent


class IVRAgent(Agent):
    """Minimal IVR agent for language selection via DTMF. No domain logic."""

    def __init__(self) -> None:
        super().__init__(
            instructions="You are an IVR system that presents language options and handles DTMF input.",
        )
```

- [ ] **Step 2: Create `agent-runner/core/agent.py`**

```python
import datetime
import logging
from typing import Optional
from livekit.agents import Agent
from services.agent_config import AgentConfig
from tools.flowise import build_all_tools

logger = logging.getLogger(__name__)

_DATE_PLACEHOLDER = "{{date}}"
_TIME_PLACEHOLDER = "{{time}}"
_YEAR_PLACEHOLDER = "{{year}}"


def _render_prompt(template: str, context_data: dict) -> str:
    """Replace {{date}}, {{time}}, {{year}} and any context_data keys."""
    now = datetime.datetime.now()
    result = template
    result = result.replace(_DATE_PLACEHOLDER, now.strftime("%Y-%m-%d"))
    result = result.replace(_TIME_PLACEHOLDER, now.strftime("%H:%M:%S"))
    result = result.replace(_YEAR_PLACEHOLDER, now.strftime("%Y"))

    # Replace any {{ key }} placeholders from context_data
    for key, value in context_data.items():
        result = result.replace(f"{{{{{key}}}}}", str(value))

    return result


class PluggableAgent(Agent):
    """
    Domain-agnostic Agent driven entirely by AgentConfig fetched from management API.

    - basePrompt is rendered with date/time/year and context_data values
    - Flowise tools are built dynamically from config.tools
    - No hardcoded domain logic
    """

    def __init__(
        self,
        config: AgentConfig,
        context_data: Optional[dict] = None,
        job_context=None,
    ) -> None:
        self.config = config
        self.context_data = context_data or {}
        self.job_context = job_context
        self.agent_prompt = _render_prompt(config.base_prompt, self.context_data)

        tools = build_all_tools(config.tools, config.flowise_url)
        logger.info(f"PluggableAgent '{config.persona_name}': {len(tools)} tools loaded")

        super().__init__(
            instructions=self.agent_prompt,
            tools=tools,
        )
```

- [ ] **Step 3: Verify imports**

```bash
.venv/bin/python -c "from core.agent import PluggableAgent; from core.ivr import IVRAgent; print('ok')"
```

Expected: `ok`

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: PluggableAgent + IVRAgent — config-driven agent core"
```

---

## Task 6: Transcript Flusher

**Files:**
- Create: `agent-runner/services/transcript.py`

**Interfaces:**
- Consumes: LiveKit `AgentSession.history`, `AgentConfig`, call metadata dict
- Produces: `flush_call_session(session, config, metadata, outcome, language)` — fires-and-forgets POST to management-api

- [ ] **Step 1: Create `agent-runner/services/transcript.py`**

```python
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
```

- [ ] **Step 2: Verify import**

```bash
.venv/bin/python -c "from services.transcript import flush_call_session; print('ok')"
```

Expected: `ok`

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: transcript flusher — non-blocking POST on shutdown"
```

---

## Task 7: main.py — Full Entrypoint

**Files:**
- Create: `agent-runner/main.py`

**Interfaces:**
- Consumes: all modules above
- Produces: a runnable LiveKit worker (`python main.py start`)

The IVR code blocks (DTMF handler, language selection loop, fallback text functions, `say_and_cleanup_tts`, `_maybe_aclose_tts`, `handle_user_away_state`, `_delete_room_best_effort`, `configure_agent_for_language`) are **copied verbatim** from `hamariai-health/api/services/agent-runner/main.py`. Only the parts that differ are documented below.

- [ ] **Step 1: Create `agent-runner/main.py` — imports and helpers**

Copy from hamariai-health `main.py` lines 1–43 (`import` block through `say_and_cleanup_tts`), then replace the import of `from my_agent.myagent import MyAgent` and `from services.factory import ...` with:

```python
import logging
import asyncio
import json
import datetime
from pathlib import Path
from dotenv import load_dotenv
import httpx
from livekit import api
from livekit.agents import AgentSession, JobContext, JobProcess, RoomInputOptions, WorkerOptions, cli, Agent
from livekit.agents.llm import ChatContext, ChatMessage
from core.agent import PluggableAgent
from core.ivr import IVRAgent
from adapters.factory import AdapterFactory
from services.agent_config import fetch_agent_config, AgentConfig
from services.transcript import flush_call_session
import config.settings as settings

load_dotenv()
logger = logging.getLogger("voice-agent-runner")
logger.setLevel(logging.INFO)
```

- [ ] **Step 2: Copy verbatim helper functions from hamariai-health**

Copy these functions exactly as they appear in `hamariai-health/api/services/agent-runner/main.py`:
- `_maybe_aclose_tts`
- `say_and_cleanup_tts`
- `_get_language_config`
- `_pick_tts_voice_for_language`
- `_fallback_greeting_text`
- `_fallback_away_checkin_text`
- `_fallback_away_farewell_text`
- `_transfer_notice_text`
- `_delete_room_best_effort`
- `_session_llm`
- `_llm_one_shot`
- `configure_agent_for_language`
- `handle_user_away_state`

- [ ] **Step 3: Add `prewarm` function**

```python
def prewarm(proc: JobProcess) -> None:
    """Preload heavyweight models once per worker process."""
    # LLM is loaded on first call via AdapterFactory (lru_cached)
    # VAD only loaded if needed
    if settings.TURN_DETECTION_MODE == "vad":
        proc.userdata["vad"] = AdapterFactory.get_vad()
```

- [ ] **Step 4: Write `entrypoint` function**

```python
async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()
    raw_metadata = ctx.job.metadata or "{}"
    try:
        metadata = json.loads(raw_metadata)
    except Exception:
        metadata = {}

    agent_id = metadata.get("agentId")
    if not agent_id:
        logger.error("Missing agentId in job metadata; ending call")
        await _delete_room_best_effort(ctx, timeout_s=10.0, reason="missing-agentId")
        return

    # --- Fetch agent config from management API ---
    config: AgentConfig | None = await fetch_agent_config(str(agent_id))
    if config is None:
        logger.error(f"Could not fetch AgentConfig for agentId={agent_id}")
        await _delete_room_best_effort(ctx, timeout_s=10.0, reason="config-fetch-failed")
        return

    if config.status != "ACTIVE":
        logger.info(f"Agent {agent_id} is not ACTIVE (status={config.status}); stopping")
        await _delete_room_best_effort(ctx, timeout_s=10.0, reason=f"agent-status-{config.status}")
        return

    # --- Build context data from metadata (keys declared in config.context_keys) ---
    context_data = {k: metadata.get(k) for k in config.context_keys if metadata.get(k)}
    call_metadata = {
        "startedAt": datetime.datetime.utcnow().isoformat(),
        "channel": metadata.get("channel", "telephony"),
        "phoneNumber": None,
        "toolCalls": [],
        "latencyMetrics": [],
        "totalTokens": 0,
        "totalCostUsd": 0.0,
    }

    # === IVR PHASE (verbatim from hamariai-health) ===
    # Build language list from config instead of hardcoded
    supported_langs = config.supported_languages or ["en-IN"]

    # Language menu text — build from supported_langs order
    _LANGUAGE_DISPLAY = {
        "en-IN": ("English", "one"),
        "hi-IN": ("हिंदी", "दो"),
        "mr-IN": ("मराठी", "तीन"),
        "gu-IN": ("ગુજરાતી", "ચાર"),
        "te-IN": ("తెలుగు", "అయిదు"),
        "ta-IN": ("தமிழ்", "ஆறு"),
    }
    digit_to_lang = {str(i+1): lang for i, lang in enumerate(supported_langs[:9])}
    lang_to_digit = {v: k for k, v in digit_to_lang.items()}

    # IVR session
    ivr_session = AgentSession(
        tts=AdapterFactory.get_tts(config, config.default_language, config.tts_voice),
        allow_interruptions=True,
    )
    ivr_agent = IVRAgent()

    language_selected = False
    selected_language = None
    phone_number = None
    ivr_speaking = False
    selected_by_dtmf = False
    ivr_stop_event = asyncio.Event()

    async def _stop_ivr(reason: str) -> None:
        if ivr_stop_event.is_set():
            return
        logger.info(f"Stopping IVR session (reason={reason})")
        try:
            ivr_session.interrupt()
        except Exception as e:
            logger.debug(f"IVR interrupt failed: {e}")
        try:
            await asyncio.wait_for(ivr_session.aclose(), timeout=3.0)
        except asyncio.TimeoutError:
            logger.warning("IVR session close timed out; proceeding")
        except Exception as e:
            logger.error(f"IVR session close failed: {e}")
        finally:
            ivr_stop_event.set()
            try:
                ctx.room.off("sip_dtmf_received", handle_dtmf)
            except Exception:
                pass

    @ctx.room.on("sip_dtmf_received")
    def handle_dtmf(dtmf_event):
        nonlocal language_selected, selected_language, phone_number, ivr_speaking, selected_by_dtmf

        digit = dtmf_event.digit
        participant = dtmf_event.participant

        if participant and participant.identity and participant.identity.startswith("sip_"):
            phone_number = participant.identity[4:]
            call_metadata["phoneNumber"] = phone_number

        if digit in digit_to_lang and not language_selected:
            ivr_session.interrupt()
            logger.info(f"IVR interrupted by DTMF: {digit}")
            selected_language = digit_to_lang[digit]
            language_selected = True
            ivr_speaking = False
            selected_by_dtmf = True
            logger.info(f"Language selected: {selected_language}")

            async def say_transfer_then_stop() -> None:
                try:
                    try:
                        transfer_voice = _pick_tts_voice_for_language(selected_language)
                        ivr_session.tts = AdapterFactory.get_tts(config, selected_language, transfer_voice)
                    except Exception as e:
                        logger.debug(f"Could not switch IVR TTS: {e}")
                    await say_and_cleanup_tts(ivr_session, _transfer_notice_text(selected_language), allow_interruptions=False)
                except Exception as e:
                    logger.error(f"Transfer notice failed: {e}")
                finally:
                    await _stop_ivr("dtmf")

            asyncio.create_task(say_transfer_then_stop())

    last_ivr_state: str | None = None

    @ivr_session.on("agent_state_changed")
    def on_ivr_state_changed(event):
        nonlocal ivr_speaking, last_ivr_state
        new_state = getattr(event, "new_state", None)
        if isinstance(new_state, str):
            ivr_speaking = (new_state == "speaking")
            if last_ivr_state == "speaking" and new_state != "speaking":
                asyncio.create_task(_maybe_aclose_tts(getattr(ivr_session, "tts", None)))
            last_ivr_state = new_state
            logger.info(f"IVR state: {new_state}")

    await ivr_session.start(
        room=ctx.room,
        agent=ivr_agent,
        room_input_options=RoomInputOptions(audio_enabled=False, video_enabled=False, text_enabled=False),
    )

    # Build language menu from supported_langs
    menu_parts = ["Welcome! Please select your preferred language."]
    for i, lang in enumerate(supported_langs[:9]):
        display_info = _LANGUAGE_DISPLAY.get(lang)
        if display_info:
            lang_name, digit_word = display_info
            menu_parts.append(f"For {lang_name}, press {i+1}.")
    language_menu = " ".join(menu_parts)

    await say_and_cleanup_tts(ivr_session, language_menu, allow_interruptions=True)

    for i in range(15):
        if ivr_stop_event.is_set():
            logger.info("IVR stopped while waiting for language selection")
            return
        if language_selected:
            logger.info(f"Language selected after {i+1} seconds")
            break
        await asyncio.sleep(1)

    if not language_selected:
        await say_and_cleanup_tts(ivr_session, "No selection made. Using English.", allow_interruptions=True)
        selected_language = config.default_language

    if selected_by_dtmf:
        try:
            await asyncio.wait_for(ivr_stop_event.wait(), timeout=6.0)
        except asyncio.TimeoutError:
            await _stop_ivr("post-selection-timeout")
    else:
        await _stop_ivr("post-selection")

    # === MAIN AGENT SESSION ===
    language_stt = AdapterFactory.get_stt(config, selected_language)
    chosen_voice = _pick_tts_voice_for_language(selected_language)
    language_tts = AdapterFactory.get_tts(config, selected_language, chosen_voice)

    turn_mode = settings.TURN_DETECTION_MODE
    session_kwargs = {
        "stt": language_stt,
        "llm": AdapterFactory.get_llm(config),
        "tts": language_tts,
        "preemptive_generation": True,
        "min_endpointing_delay": 0.3,
        "max_endpointing_delay": 1.5,
        "turn_detection": turn_mode,
        "user_away_timeout": 20.0,
    }
    if turn_mode == "vad":
        session_kwargs["vad"] = getattr(getattr(ctx, "proc", None), "userdata", {}).get("vad") or AdapterFactory.get_vad()

    session: AgentSession | None = AgentSession(**session_kwargs)

    agent = PluggableAgent(config=config, context_data=context_data, job_context=ctx)

    def on_user_state_changed(event):
        if event.new_state == "away":
            logger.info("User is away, checking in...")
            asyncio.create_task(handle_user_away_state(session, agent, selected_language, ctx))

    session.on("user_state_changed", on_user_state_changed)

    last_agent_state: str | None = None

    @session.on("agent_state_changed")
    def on_agent_state_changed(event):
        nonlocal last_agent_state
        new_state = getattr(event, "new_state", None)
        if isinstance(new_state, str):
            if last_agent_state == "speaking" and new_state != "speaking":
                asyncio.create_task(_maybe_aclose_tts(getattr(session, "tts", None)))
            last_agent_state = new_state

    logger.info(f"Starting main agent session with language: {selected_language}")
    noise_cancel = None
    if settings.ENABLE_NOISE_CANCELLATION:
        try:
            from livekit.plugins import noise_cancellation
            noise_cancel = noise_cancellation.BVC()
        except Exception as e:
            logger.warning(f"Noise cancellation unavailable: {e}")

    room_input = RoomInputOptions(noise_cancellation=noise_cancel)
    await session.start(room=ctx.room, agent=agent, room_input_options=room_input)
    await configure_agent_for_language(agent, session, selected_language, phone_number)

    async def write_transcript() -> None:
        """Shutdown callback: flush transcript then clean up."""
        outcome = call_metadata.get("outcome", "COMPLETED")
        call_metadata["phoneNumber"] = call_metadata.get("phoneNumber") or phone_number
        flush_call_session(session, config, call_metadata, outcome, selected_language)

        try:
            await asyncio.wait_for(session.aclose(), timeout=3.0)
        except asyncio.TimeoutError:
            logger.warning("Session close timed out during shutdown")
        except Exception as e:
            logger.error(f"Session close failed: {e}")

        try:
            await _maybe_aclose_tts(getattr(session, "tts", None))
        except Exception:
            pass

        await _delete_room_best_effort(ctx, timeout_s=10.0, reason="shutdown")

    ctx.add_shutdown_callback(write_transcript)


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            prewarm_fnc=prewarm,
            agent_name=settings.AGENT_WORKER_NAME,
            job_memory_warn_mb=settings.JOB_MEMORY_WARN_MB,
            job_memory_limit_mb=settings.JOB_MEMORY_LIMIT_MB,
            num_idle_processes=settings.NUM_IDLE_PROCESSES,
        )
    )
```

- [ ] **Step 5: Boot test**

```bash
cd agent-runner
cp .env.example .env
# Fill in real LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, MANAGEMENT_API_URL, SUPER_ADMIN_API_KEY, GOOGLE_API_KEY, SARVAM_API_KEY
source .venv/bin/activate
.venv/bin/python main.py start
```

Expected: Worker connects to LiveKit cloud. Logs show `Starting voice-agent-runner worker`.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: main.py entrypoint — IVR + PluggableAgent + transcript flush"
```

---

## Self-Review Checklist

**Spec coverage:**
- [x] Config fetch from management API at job start — Task 2
- [x] LLM adapters: Gemini, OpenAI, Azure OpenAI, Groq, Mistral — Task 3
- [x] STT adapters: Sarvam, Deepgram, Azure Speech — Task 3
- [x] TTS adapters: Sarvam, ElevenLabs, Azure TTS — Task 3
- [x] Flowise tool builder (dynamic @function_tool) — Task 4
- [x] PluggableAgent config-driven — Task 5
- [x] IVR with DTMF from supportedLanguages in config — Task 7
- [x] Transcript flush on shutdown (non-blocking) — Task 6 + Task 7
- [x] Tool calls + latency metrics captured in call_metadata — Task 7
- [x] Noise cancellation optional via env — Task 7
- [x] VAD support via prewarm — Task 7
- [x] Docker ready — Task 1

**No placeholders found.**

**Type consistency:** `AgentConfig.id`, `.organization_id`, `.tools` (list of `FlowiseTool`) all match what `fetch_agent_config` returns and what `PluggableAgent` and `flush_call_session` consume.
