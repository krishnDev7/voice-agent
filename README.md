# Voice Agent System

A plug-and-play AI voice agent system built with LiveKit, NestJS, and Python.

## System Architecture

The repository is split into three main components:

1. **`management-api`** (NestJS / Prisma): Manages tenants, agents, organization settings, generates LiveKit tokens for the web client, and receives webhooks/transcripts at the end of calls.
2. **`agent-runner`** (Python): The LiveKit worker process. Connects to the LiveKit cloud, intercepts WebRTC audio, handles STT/TTS (using Sarvam by default), and interfaces with a local or remote LLM (Qwen, OpenAI, etc.).
3. **`agent-playground`**: A lightweight, static HTML client to test your agent over WebRTC directly from the browser.

## Prerequisites

- **Node.js** (v18+) & `npm`/`yarn`
- **Python** (v3.9+)
- **Docker & Docker Compose** (for running the local PostgreSQL database)
- **LiveKit Cloud Account**: You will need a Project URL, API Key, and API Secret from [LiveKit Cloud](https://cloud.livekit.io/).
- **LLM/TTS Providers**: Sarvam API key for Hindi/English speech, and a local or remote OpenAI-compatible LLM endpoint.

---

## 1. Setup Database

Start the local PostgreSQL database using Docker Compose:
```bash
docker-compose up -d
```

---

## 2. Setup Management API

Navigate to the `management-api` directory:
```bash
cd management-api
npm install
```

Set up your environment variables:
```bash
cp .env.example .env
```
Edit `.env` and configure your Database URL, Super Admin API Key, and LiveKit credentials:
```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/voice_agent
SUPER_ADMIN_API_KEY=your-secret-api-key
PORT=3100

LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your_api_key
LIVEKIT_API_SECRET=your_api_secret
```

Run database migrations and start the server:
```bash
npx prisma migrate dev
npm run start:dev
```

---

## 3. Setup Agent Runner (Python Worker)

In a new terminal window, navigate to the `agent-runner` directory:
```bash
cd agent-runner
```

Create a virtual environment and install dependencies:
```bash
python -m venv .venv
source .venv/bin/activate
##OR windows command based on your system
pip install -r requirements.txt
```

Set up your environment variables:
```bash
cp .env.example .env
```
Edit `.env` and configure your LiveKit credentials, Management API URL, LLM endpoint, and Sarvam API key:
```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your_api_key
LIVEKIT_API_SECRET=your_api_secret

MANAGEMENT_API_URL=http://localhost:3100
SARVAM_API_KEY=your_sarvam_key

# Very Important for local macOS development without Krisp enterprise license:
ENABLE_NOISE_CANCELLATION=0 
```
*(Note: If `ENABLE_NOISE_CANCELLATION=1` is set locally, the audio stream will silently crash and the agent will produce no audio output).*

Start the Python worker:
```bash
python main.py start
```
You should see logs indicating the worker has connected to LiveKit and is available.

---

## 4. Testing with the Agent Playground

You can easily test the setup using the built-in playground.

1. Ensure both the **Management API** and **Agent Runner** are running.
2. Open `/agent-playground/index.html` in your web browser.
3. Use `cURL` to create your first Tenant and Agent.

First, create a Tenant/Organization:
```bash
curl -X POST http://localhost:3100/tenants \
-H "Content-Type: application/json" \
-H "x-api-key: your-secret-api-key" \
-d '{"name": "My Test Org"}'
```
*Note the `id` returned from this request (this is your `<ORG_ID>`).*

Next, create an Agent using that `<ORG_ID>`:
```bash
curl -X POST http://localhost:3100/agents \
-H "Content-Type: application/json" \
-H "x-api-key: your-secret-api-key" \
-d '{
  "name": "Local Qwen Agent",
  "organizationId": "<ORG_ID>",
  "personaName": "Test Assistant",
  "basePrompt": "You are a helpful assistant.",
  "llmProvider": "LOCAL_LLM",
  "llmModel": "qwen2.5:14b",
  "sttProvider": "SARVAM",
  "ttsProvider": "SARVAM",
  "defaultLanguage": "hi-IN",
  "supportedLanguages": ["hi-IN", "en-IN"]
}'
```
*Note the `id` returned from this request (this is your `agentId`).*
4. Fill out the playground form:
   - **Management API URL**: `http://localhost:3100`
   - **API Key**: The `SUPER_ADMIN_API_KEY` you defined in your `.env`
   - **Agent ID**: The ID of the agent you created.
5. Click **Load** to fetch the agent's system prompt (optional).
6. Click **Start Call** to connect. 

*Note on IVR:* The agent includes a 15-second IVR phase (waiting for a DTMF dial-pad tone to select language). Since the web playground lacks a dial pad, wait 15 seconds in silence; it will automatically timeout, default to English, and start speaking with you!
