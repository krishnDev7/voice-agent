# Plan C: Agent Playground (Test Frontend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a minimal single-file HTML test frontend that lets a developer enter an agentId, start a WebRTC browser call to any running agent, and end it — without any build tools.

**Architecture:** Single `index.html` file. Vanilla JS + LiveKit Client SDK from CDN. Calls `POST /tokens/web` on the management-api to mint a token, then uses `LivekitClient.Room` to connect.

**Tech Stack:** HTML5, Vanilla JS (ES2020), LiveKit JS Client SDK (CDN), no build step

## Global Constraints

- File: `voice-agent/agent-playground/index.html` — single file, no npm, no bundler
- Management API URL is entered by the user in the UI (not hardcoded), so the playground works against local or remote deployments
- LiveKit JS SDK loaded from CDN: `https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.umd.min.js`
- API key entered in the UI (not hardcoded in HTML)
- No transcript display in v1 — audio only

---

## Task 1: Agent Playground HTML

**Files:**
- Create: `agent-playground/index.html`

**Interfaces:**
- Calls: `POST {managementApiUrl}/tokens/web` with `{ agentId, identity }` → `{ token, livekitUrl, roomName }`
- Uses: `LivekitClient.Room` to connect and publish local audio

- [ ] **Step 1: Create `agent-playground/index.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Voice Agent Playground</title>
  <script src="https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.umd.min.js"></script>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #0f0c29, #302b63, #24243e);
      font-family: 'Inter', system-ui, sans-serif;
      color: #e2e8f0;
    }

    .card {
      background: rgba(255,255,255,0.05);
      border: 1px solid rgba(255,255,255,0.1);
      backdrop-filter: blur(20px);
      border-radius: 20px;
      padding: 40px;
      width: 440px;
      box-shadow: 0 25px 50px rgba(0,0,0,0.4);
    }

    .logo {
      font-size: 28px;
      font-weight: 700;
      background: linear-gradient(90deg, #a78bfa, #60a5fa);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      margin-bottom: 8px;
    }

    .subtitle {
      color: #94a3b8;
      font-size: 14px;
      margin-bottom: 32px;
    }

    label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #94a3b8;
      margin-bottom: 8px;
    }

    input {
      width: 100%;
      padding: 12px 16px;
      background: rgba(255,255,255,0.07);
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 10px;
      color: #e2e8f0;
      font-size: 14px;
      outline: none;
      transition: border-color 0.2s;
      margin-bottom: 20px;
    }

    input:focus { border-color: #a78bfa; }
    input::placeholder { color: #475569; }

    .btn {
      width: 100%;
      padding: 14px;
      border: none;
      border-radius: 12px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      margin-bottom: 12px;
    }

    .btn-primary {
      background: linear-gradient(135deg, #7c3aed, #2563eb);
      color: #fff;
      box-shadow: 0 4px 15px rgba(124,58,237,0.35);
    }

    .btn-primary:hover { transform: translateY(-1px); box-shadow: 0 8px 25px rgba(124,58,237,0.5); }
    .btn-primary:active { transform: translateY(0); }
    .btn-primary:disabled { opacity: 0.45; cursor: not-allowed; transform: none; }

    .btn-danger {
      background: rgba(239,68,68,0.15);
      color: #f87171;
      border: 1px solid rgba(239,68,68,0.3);
      display: none;
    }

    .btn-danger:hover { background: rgba(239,68,68,0.25); }

    .status {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 16px;
      background: rgba(255,255,255,0.04);
      border-radius: 10px;
      font-size: 14px;
      color: #94a3b8;
      margin-top: 8px;
      min-height: 48px;
    }

    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #334155;
      flex-shrink: 0;
      transition: background 0.3s;
    }

    .dot.idle { background: #334155; }
    .dot.connecting { background: #f59e0b; animation: pulse 1s infinite; }
    .dot.connected { background: #22c55e; animation: pulse 1.5s infinite; }
    .dot.ended { background: #ef4444; animation: none; }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }

    .divider {
      border: none;
      border-top: 1px solid rgba(255,255,255,0.07);
      margin: 28px 0;
    }

    .room-info {
      font-size: 12px;
      color: #475569;
      word-break: break-all;
      margin-top: 12px;
      display: none;
    }

    .error-msg {
      color: #f87171;
      font-size: 13px;
      margin-top: 10px;
      display: none;
    }
  </style>
</head>
<body>
<div class="card">
  <div class="logo">🎙️ Agent Playground</div>
  <div class="subtitle">Test your voice agent over WebRTC before going live</div>

  <label for="apiUrl">Management API URL</label>
  <input
    id="apiUrl"
    type="url"
    placeholder="http://localhost:3100"
    value="http://localhost:3100"
  />

  <label for="apiKey">API Key</label>
  <input
    id="apiKey"
    type="password"
    placeholder="your-super-admin-api-key"
  />

  <label for="agentId">Agent ID</label>
  <input
    id="agentId"
    type="text"
    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
  />

  <hr class="divider" />

  <button id="startBtn" class="btn btn-primary" onclick="startCall()">
    🔌 Start Call
  </button>
  <button id="endBtn" class="btn btn-danger" onclick="endCall()">
    📵 End Call
  </button>

  <div class="status" id="status">
    <span class="dot idle" id="dot"></span>
    <span id="statusText">Ready — fill in your agent ID and press Start Call</span>
  </div>

  <div class="room-info" id="roomInfo"></div>
  <div class="error-msg" id="errorMsg"></div>
</div>

<script>
  let room = null;
  let localTrack = null;

  function setStatus(state, text) {
    const dot = document.getElementById('dot');
    dot.className = `dot ${state}`;
    document.getElementById('statusText').textContent = text;
  }

  function showError(msg) {
    const el = document.getElementById('errorMsg');
    el.textContent = msg;
    el.style.display = 'block';
    setTimeout(() => { el.style.display = 'none'; }, 6000);
  }

  async function startCall() {
    const apiUrl = document.getElementById('apiUrl').value.trim().replace(/\/$/, '');
    const apiKey = document.getElementById('apiKey').value.trim();
    const agentId = document.getElementById('agentId').value.trim();

    if (!apiUrl || !apiKey || !agentId) {
      showError('Please fill in all three fields before starting a call.');
      return;
    }

    document.getElementById('startBtn').disabled = true;
    setStatus('connecting', 'Requesting token from management API…');

    let token, livekitUrl, roomName;
    try {
      const resp = await fetch(`${apiUrl}/tokens/web`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ agentId, identity: `web-${Date.now()}` }),
      });

      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(`API ${resp.status}: ${err}`);
      }

      const data = await resp.json();
      token = data.token;
      livekitUrl = data.livekitUrl;
      roomName = data.roomName;
    } catch (e) {
      showError(`Failed to get token: ${e.message}`);
      setStatus('ended', 'Token request failed — check API URL and key');
      document.getElementById('startBtn').disabled = false;
      return;
    }

    setStatus('connecting', 'Connecting to LiveKit room…');

    try {
      room = new LivekitClient.Room({
        adaptiveStream: true,
        dynacast: true,
      });

      room.on(LivekitClient.RoomEvent.Disconnected, () => {
        setStatus('ended', 'Call ended');
        document.getElementById('endBtn').style.display = 'none';
        document.getElementById('startBtn').disabled = false;
        document.getElementById('roomInfo').style.display = 'none';
      });

      room.on(LivekitClient.RoomEvent.ParticipantConnected, (participant) => {
        setStatus('connected', `Connected — agent "${participant.identity}" joined`);
      });

      await room.connect(livekitUrl, token);

      // Publish local microphone
      localTrack = await LivekitClient.createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true });
      await room.localParticipant.publishTrack(localTrack);

      setStatus('connected', 'Call active — speak to your agent');
      document.getElementById('endBtn').style.display = 'block';
      document.getElementById('roomInfo').textContent = `Room: ${roomName}`;
      document.getElementById('roomInfo').style.display = 'block';
    } catch (e) {
      showError(`Connection failed: ${e.message}`);
      setStatus('ended', 'Connection failed');
      document.getElementById('startBtn').disabled = false;
      if (room) { try { await room.disconnect(); } catch (_) {} room = null; }
    }
  }

  async function endCall() {
    setStatus('ended', 'Ending call…');
    if (localTrack) {
      try { localTrack.stop(); } catch (_) {}
      localTrack = null;
    }
    if (room) {
      try { await room.disconnect(); } catch (_) {}
      room = null;
    }
    document.getElementById('endBtn').style.display = 'none';
    document.getElementById('startBtn').disabled = false;
    document.getElementById('roomInfo').style.display = 'none';
    setStatus('idle', 'Call ended — ready for another test');
  }
</script>
</body>
</html>
```

- [ ] **Step 2: Open and test manually**

```bash
open /Users/devforge/Projects/codeshastra/voice-agent/agent-playground/index.html
```

Test checklist:
1. Enter `http://localhost:3100` as API URL
2. Enter your `SUPER_ADMIN_API_KEY`
3. Enter a valid Agent ID from Task 3 of Plan A
4. Click **Start Call** → status dot turns yellow "connecting"
5. Token request succeeds → status turns green "Call active"
6. Agent runner picks up the job and joins room → status shows agent identity
7. Speak into microphone — agent should respond via TTS (audio plays in browser)
8. Click **End Call** → status turns red "ended"

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: agent-playground — minimal WebRTC test UI for voice agents"
```

---

## Self-Review Checklist

**Spec coverage:**
- [x] Enter agentId and click Start Call → token minted → WebRTC connected — ✅
- [x] Status badge: connecting / connected / ended — ✅
- [x] End Call button — ✅
- [x] No transcript display (v1 scope) — ✅
- [x] No build step (single HTML file) — ✅
- [x] Works against any deployment (configurable API URL in UI) — ✅
- [x] LiveKit JS SDK from CDN — ✅

**No placeholders found. No TBDs.**
