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

# Local LLM
LOCAL_LLM_BASE_URL = os.getenv("LOCAL_LLM_BASE_URL", "http://163.227.190.33:8000/v1")
LOCAL_LLM_API_KEY = os.getenv("LOCAL_LLM_API_KEY", "dummy")

# Global Flowise fallback
FLOWISE_URL = os.getenv("FLOWISE_URL", "")

# Performance
TURN_DETECTION_MODE = os.getenv("TURN_DETECTION_MODE", "stt")
ENABLE_NOISE_CANCELLATION = os.getenv("ENABLE_NOISE_CANCELLATION", "1") in ("1", "true", "True")
NUM_IDLE_PROCESSES = int(os.getenv("NUM_IDLE_PROCESSES", "0"))
JOB_MEMORY_WARN_MB = float(os.getenv("JOB_MEMORY_WARN_MB", "400"))
JOB_MEMORY_LIMIT_MB = float(os.getenv("JOB_MEMORY_LIMIT_MB", "0"))
