import logging
from functools import lru_cache
from typing import Optional
import importlib
import config.settings as settings
from services.agent_config import AgentConfig

# Preload LiveKit plugins on the main thread to avoid thread check errors during lazy loading
_PLUGINS = ["google", "openai", "sarvam", "deepgram", "azure", "elevenlabs", "silero", "noise_cancellation"]
for _p in _PLUGINS:
    try:
        importlib.import_module(f"livekit.plugins.{_p}")
    except ImportError:
        pass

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

        elif provider == "LOCAL_LLM":
            from livekit.plugins import openai as lk_openai
            return lk_openai.LLM(
                model=model,
                api_key=settings.LOCAL_LLM_API_KEY,
                base_url=settings.LOCAL_LLM_BASE_URL,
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
