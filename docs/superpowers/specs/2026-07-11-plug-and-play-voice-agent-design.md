# Plug & Play Voice Agent Platform — Design Spec

**Date:** 2026-07-11  
**Status:** Approved  
**Repo:** `voice-agent`  
**Based on:** `hamariai-health/api/services/agent-runner` + `hamariai-health/api/services/aiagents-service`

---

## Overview

A platform-agnostic, configurable voice agent platform for call center use cases (real estate, medical, sales, etc.).

**Core principle:** The agent's identity, prompt, language support, LLM/STT/TTS adapter choices, and Flowise tool bindings are stored in a database. The Python LiveKit worker reads this config at job start — no redeployment needed to change agent behavior.

**Deployment model:** Single multi-tenant platform (shared infra, org-scoped data) that can also be exported as an isolated per-client deployment by swapping `.env` and running `docker-compose up`.

---

## Monorepo Structure

```
voice-agent/
├── agent-runner/               # Python LiveKit worker
│   ├── main.py                 # Entrypoint — IVR + session lifecycle (hamariai pattern)
│   ├── core/
│   │   ├── agent.py            # PluggableAgent(Agent) — config-driven
│   │   └── ivr.py              # IVRAgent + DTMF handler (extracted, identical to hamariai)
│   ├── adapters/
│   │   ├── factory.py          # AdapterFactory — maps config enum → plugin instance
│   │   ├── llm/
│   │   │   ├── google.py       # Google Gemini (default)
│   │   │   ├── openai.py       # OpenAI GPT-4o
│   │   │   ├── azure_openai.py # Azure OpenAI
│   │   │   ├── groq.py         # Groq
│   │   │   └── mistral.py      # Mistral
│   │   ├── stt/
│   │   │   ├── sarvam.py       # Sarvam (Indian languages)
│   │   │   ├── deepgram.py     # Deepgram
│   │   │   └── azure_speech.py # Azure Speech
│   │   └── tts/
│   │       ├── sarvam.py       # Sarvam (default for Indian langs)
│   │       ├── elevenlabs.py   # ElevenLabs
│   │       └── azure_tts.py    # Azure TTS
│   ├── tools/
│   │   └── flowise.py          # Generic Flowise tool builder
│   ├── services/
│   │   ├── agent_config.py     # Fetch AgentConfig from management-api at job start
│   │   └── transcript.py       # Post call transcript + metrics to management-api on shutdown
│   ├── config/
│   │   └── settings.py         # Env vars (LK URL, adapter API keys)
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
│
├── management-api/             # NestJS + Prisma + PostgreSQL
│   ├── src/
│   │   ├── modules/
│   │   │   ├── agents/         # CRUD for AgentConfig
│   │   │   ├── tenants/        # Org/tenant management
│   │   │   ├── telephony/      # Plivo + LiveKit SIP (hamariai pattern)
│   │   │   ├── adapter-keys/   # Per-org encrypted credential store
│   │   │   ├── tokens/         # Mint LiveKit tokens (web + telephony)
│   │   │   ├── calls/          # CallSession CRUD + transcript ingestion endpoint
│   │   │   └── analytics/      # Aggregated metrics API (served to dashboard)
│   │   ├── prisma/
│   │   │   └── schema.prisma
│   │   └── main.ts
│   ├── Dockerfile
│   └── .env.example
│
├── agent-playground/           # Minimal test frontend
│   └── index.html              # Vanilla JS + LiveKit JS SDK (CDN)
│
├── docker-compose.yml          # Postgres + management-api + agent-runner
└── README.md
```

---

## Database Schema (PostgreSQL + Prisma)

### Enums

```prisma
enum AgentStatus { ACTIVE INACTIVE }
enum LLMProvider { GOOGLE_GEMINI OPENAI AZURE_OPENAI GROQ MISTRAL }
enum STTProvider { SARVAM DEEPGRAM AZURE_SPEECH }
enum TTSProvider { SARVAM ELEVENLABS AZURE_TTS }
enum TelephonyProvider { PLIVO TWILIO }
enum Status { ACTIVE INACTIVE }
```

### Core Models

```prisma
model Organization {
  id           String                 @id @default(uuid())
  name         String
  address      String?
  agents       AgentConfig[]
  phoneNumbers TelephonyPhoneNumber[]
  integrations TelephonyIntegration[]
  callSessions CallSession[]
  createdAt    DateTime               @default(now())
}

model CallSession {
  id              String      @id @default(uuid())
  agentId         String
  agent           AgentConfig @relation(fields: [agentId], references: [id])
  organizationId  String
  organization    Organization @relation(fields: [organizationId], references: [id])

  // --- Call Metadata ---
  phoneNumber     String?                   // caller's number (from DTMF/SIP identity)
  channel         String      @default("telephony")  // "telephony" | "web"
  language        String?                   // selected language code e.g. "hi-IN"
  startedAt       DateTime    @default(now())
  endedAt         DateTime?
  durationSeconds Int?                      // computed on shutdown
  outcome         CallOutcome @default(UNKNOWN)

  // --- Transcript ---
  // Array of: { role: "agent"|"user", text, timestamp }
  transcript      Json        @default("[]")

  // --- Tool Calls ---
  // Array of: { turnIndex, toolName, flowId, inputSummary, outputSummary, durationMs }
  toolCalls       Json        @default("[]")

  // --- Latency Metrics ---
  // Array of: { turnIndex, type: "stt"|"llm"|"tts", durationMs }
  latencyMetrics  Json        @default("[]")

  // --- Cost ---
  estimatedTokens Int?                      // total tokens used
  estimatedCostUsd Float?                   // tokens × AVERAGE_TOKEN_COST

  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt
}

enum CallOutcome {
  COMPLETED      // user said goodbye / normal end
  USER_ABANDONED // user went away (away-state handler triggered)
  AGENT_ERROR    // unhandled exception in runner
  UNKNOWN        // default
}

model AgentConfig {
  id              String      @id @default(uuid())
  name            String                          // display name e.g. "Real Estate Agent"
  organizationId  String
  organization    Organization @relation(fields: [organizationId], references: [id])
  status          AgentStatus  @default(ACTIVE)
  callSessions    CallSession[]

  // --- Identity ---
  personaName     String      @default("Assistant") // spoken name
  basePrompt      String      // system prompt, supports {{date}} {{time}} {{year}} placeholders

  // --- Language / IVR ---
  defaultLanguage String      @default("en-IN")
  // Array of IETF language codes: ["en-IN", "hi-IN", "mr-IN"]
  supportedLanguages Json     @default("[\"en-IN\"]")

  // --- Adapter Selection ---
  llmProvider     LLMProvider @default(GOOGLE_GEMINI)
  llmModel        String      @default("gemini-2.5-flash")
  sttProvider     STTProvider @default(SARVAM)
  sttModel        String?     // optional model override
  ttsProvider     TTSProvider @default(SARVAM)
  ttsVoice        String      @default("anushka")

  // --- Tools (Flowise flows) ---
  // Array of: { name, description, flowId, paramSchema: JsonSchema object }
  tools           Json        @default("[]")

  // --- Runtime Context ---
  // Keys that will be injected from job metadata into the agent's context
  // e.g. ["orgId", "clinicId", "agentPhone"]
  contextKeys     Json        @default("[]")

  // --- Telephony ---
  phoneNumbers    TelephonyPhoneNumber[]

  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt
}

model TelephonyIntegration {
  id              String              @id @default(uuid())
  provider        TelephonyProvider
  accountSid      String
  authToken       String
  authId          String?
  organizationId  String
  organization    Organization        @relation(fields: [organizationId], references: [id])
  status          Status              @default(ACTIVE)
  createdBy       String
  phoneNumbers    TelephonyPhoneNumber[]
  createdAt       DateTime            @default(now())
  updatedAt       DateTime            @updatedAt
}

model TelephonyPhoneNumber {
  id              String              @id @default(uuid())
  phoneNumber     String              @unique
  friendlyName    String?
  capabilities    Json?
  metadata        Json?
  integrationId   String
  integration     TelephonyIntegration @relation(fields: [integrationId], references: [id])
  organizationId  String?
  organization    Organization?       @relation(fields: [organizationId], references: [id])
  agentId         String?
  agent           AgentConfig?        @relation(fields: [agentId], references: [id])
  status          Status              @default(ACTIVE)
  createdAt       DateTime            @default(now())
  updatedAt       DateTime            @updatedAt
}
```

---

## Agent Runner — Key Design Decisions

### `agent_config.py` — Config Fetcher
Fetches `AgentConfig` from `GET /agents/:id` using `SUPER_ADMIN_API_KEY` header. Same pattern as `hamariai-health`'s `_fetch_agent_details`. Returns a typed dataclass.

### `adapters/factory.py` — AdapterFactory
```python
class AdapterFactory:
    @staticmethod
    def get_llm(provider: LLMProvider, model: str) -> LLM: ...
    
    @staticmethod  
    def get_stt(provider: STTProvider, language: str, model: str | None) -> STT: ...
    
    @staticmethod
    def get_tts(provider: TTSProvider, language: str, voice: str) -> TTS: ...
```
Each provider maps to its LiveKit plugin. Adding a new provider = add one `elif` branch.

### `tools/flowise.py` — Dynamic Tool Builder
```python
def build_flowise_tool(name: str, description: str, flow_id: str, param_schema: dict):
    """Returns a @function_tool decorated async function for the given Flowise flow."""
```
The runner calls this for each entry in `config.tools` and passes the resulting list to `PluggableAgent`.

### `core/agent.py` — PluggableAgent
```python
class PluggableAgent(Agent):
    def __init__(self, config: AgentConfig, context_data: dict):
        prompt = self._render_prompt(config.basePrompt, context_data)
        tools = [build_flowise_tool(**t) for t in config.tools]
        super().__init__(instructions=prompt, tools=tools)
```
No hardcoded domain logic. All domain behavior lives in the Flowise flows.

### `main.py` — Entrypoint Flow
1. `ctx.connect()`
2. Read `agentId` from job metadata
3. Fetch `AgentConfig` (status check → bail if INACTIVE)
4. Run IVR with `config.supportedLanguages` (same DTMF loop as hamariai-health)
5. Wait for language selection
6. `AdapterFactory.get_stt/tts/llm(config, language)`
7. Instantiate `PluggableAgent(config, context_data_from_metadata)`
8. `AgentSession.start()` (identical to hamariai-health)
9. `configure_agent_for_language()` (same helper, copy-pasted)
10. Register away-state + shutdown handlers (identical)

Steps 4, 8, 9, 10 are **verbatim copies** from hamariai-health.

---

## Management API — Module Breakdown

### `agents` module
- `POST /agents` — Create AgentConfig
- `GET /agents` — List (org-scoped, paginated)
- `GET /agents/:id` — Fetch by ID (used by agent-runner at job start)
- `PATCH /agents/:id` — Update config
- `DELETE /agents/:id` — Delete
- `PATCH /agents/:id/status` — Activate/deactivate

### `tenants` module
- `POST /tenants` — Create organization
- `GET /tenants` — List
- `GET /tenants/:id` — Detail
- `PATCH /tenants/:id` — Update

### `telephony` module
Identical to `hamariai-health`'s telephony service:
- Plivo integration CRUD
- Phone number import/assign/unassign
- LiveKit SIP trunk + dispatch rule creation (uses `AI_AGENT_NAME` env var)

### `adapter-keys` module
- `POST /adapter-keys` — Store encrypted API key for a provider+org combo
- `GET /adapter-keys` — List (returns masked values)
- `DELETE /adapter-keys/:id` — Remove

The agent-runner resolves the correct API key at job start: org-specific key → fall back to global env var.

### `tokens` module
- `POST /tokens/web` — body: `{ agentId, identity? }` → returns `{ token, livekitUrl }`
  - Mints a short-lived LiveKit participant token for browser WebRTC connection
  - Used exclusively by the `agent-playground` test frontend

### `calls` module
Receives call data from the agent-runner on session shutdown. All writes are fire-and-forget from the runner (non-blocking).

- `POST /calls` — body: full `CallSession` payload → creates record
  - Called by `agent_runner/services/transcript.py` in the LiveKit shutdown callback
- `GET /calls` — list calls (org-scoped, paginated, filterable by agentId / language / outcome / date range)
- `GET /calls/:id` — full detail (transcript, tool calls, latency metrics)
- `GET /calls/:id/transcript` — returns transcript turns only (for replay)

**Runner-side (`services/transcript.py`):**
```python
async def flush_call_session(session, config, metadata, outcome, language):
    """Collect session history, compute metrics, POST to management-api."""
    transcript = [
        {"role": msg.role, "text": msg.content, "timestamp": msg.created_at.isoformat()}
        for msg in session.history.items
    ]
    payload = {
        "agentId": config.id,
        "organizationId": config.organizationId,
        "phoneNumber": metadata.get("phoneNumber"),
        "channel": metadata.get("channel", "telephony"),
        "language": language,
        "startedAt": metadata["startedAt"],
        "endedAt": datetime.utcnow().isoformat(),
        "outcome": outcome,
        "transcript": transcript,
        "toolCalls": metadata.get("toolCalls", []),
        "latencyMetrics": metadata.get("latencyMetrics", []),
        "estimatedTokens": metadata.get("totalTokens"),
        "estimatedCostUsd": metadata.get("totalCostUsd"),
    }
    # Non-blocking POST — runner does not wait for response
    asyncio.create_task(_post_call_session(payload))
```

### `analytics` module
All queries are org-scoped. Aggregated from the `CallSession` table — no separate OLAP store needed for v1 (Postgres GROUP BY is sufficient at expected call volumes).

- `GET /analytics/summary` — query params: `agentId?, from, to`
  - Returns:
    ```json
    {
      "totalCalls": 342,
      "avgDurationSeconds": 87,
      "callsByOutcome": { "COMPLETED": 290, "USER_ABANDONED": 44, "AGENT_ERROR": 8 },
      "callsByLanguage": { "en-IN": 120, "hi-IN": 180, "mr-IN": 42 },
      "estimatedTotalCostUsd": 4.21
    }
    ```
- `GET /analytics/calls-over-time` — daily/weekly/monthly bucketed call counts
  - Query params: `agentId?, from, to, granularity=day|week|month`
- `GET /analytics/tool-usage` — per-tool call frequency and avg duration
  - Groups `toolCalls` JSON arrays across sessions using Postgres `jsonb_array_elements`
- `GET /analytics/latency` — avg STT/LLM/TTS latency per agent over time

---

## Test Frontend (`agent-playground/index.html`)

Single HTML file. No build step. Uses LiveKit JS SDK from CDN (`livekit-client`).

**UI:**
- Agent ID text input
- "Start Call" button → `POST /tokens/web` → connect LiveKit room
- Status badge: `Connecting… / Connected / Ended`
- "End Call" button (visible only when connected)
- No transcript display (v1)

**Token flow:**
1. User enters `agentId`, clicks Start Call
2. Frontend calls management-api `POST /tokens/web { agentId }`
3. API creates a LiveKit room named `web-test-{agentId}-{timestamp}`, mints a participant token
4. API dispatches the agent job to the LiveKit worker (same dispatch as telephony, but channel is `web`)
5. Frontend connects with the token — audio channel opens between browser and agent

---

## Deployment

### Local Dev
```bash
docker-compose up
# Starts: postgres + management-api (port 3000) + agent-runner (LiveKit worker)
# agent-playground served as static file (open index.html directly)
```

### Per-Client Isolation
Each client gets its own deployment:
1. Clone repo
2. Set `.env` (their LK project, Plivo account, adapter keys)
3. `docker-compose up` on any VPS / AWS ECS / Azure AKS pod

The agent-runner is **stateless** — scales horizontally. LiveKit dispatches jobs across workers automatically.

---

## Language Support (IVR)

Supported languages (same as hamariai-health, driven by `supportedLanguages` in AgentConfig):

| Code | Language | DTMF Digit |
|------|----------|-----------|
| en-IN | English | 1 |
| hi-IN | Hindi | 2 |
| mr-IN | Marathi | 3 |
| gu-IN | Gujarati | 4 |
| te-IN | Telugu | 5 |
| ta-IN | Tamil | 6 |

IVR digit-to-language mapping is derived from the order of `supportedLanguages` in the config. If only 2 languages are configured, only 2 DTMF options are presented.

---

## What Is Explicitly NOT In v1

- No Twilio telephony (placeholder only, same as hamariai-health)
- No language auto-detection from speech (no IVR bypass)
- No webhook-based generic tools (Flowise only, per decision)
- No authentication on management-api v1 (API key guard via `x-api-key` header, same as hamariai)
- No real-time streaming analytics (metrics are computed on-demand from `CallSession` table via Postgres aggregation)
