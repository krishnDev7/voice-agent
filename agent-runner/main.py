import logging
import asyncio
import json
import datetime
from typing import Optional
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


async def _maybe_aclose_tts(tts) -> None:
    """Best-effort close for TTS websocket/buffers (Sarvam TTS supports aclose())."""
    if tts is None:
        return
    aclose = getattr(tts, "aclose", None)
    if not callable(aclose):
        return
    try:
        await aclose()
    except Exception as e:
        logger.debug(f"TTS aclose failed: {e}")


async def say_and_cleanup_tts(session: AgentSession, text: str, **kwargs) -> None:
    """Speak via session TTS, then close the underlying websocket/buffers."""
    try:
        await session.say(text, **kwargs)
    except RuntimeError as e:
        # LiveKit raises if the participant disconnects and the session is auto-closed.
        if "isn't running" in str(e):
            return
        raise
    finally:
        await _maybe_aclose_tts(getattr(session, "tts", None))


def _get_language_config(language_code: str) -> dict:
    language_configs = {
        "en-IN": {"language_name": "English"},
        "hi-IN": {"language_name": "Hindi"},
        "mr-IN": {"language_name": "Marathi"},
        "gu-IN": {"language_name": "Gujarati"},
        "te-IN": {"language_name": "Telugu"},
        "ta-IN": {"language_name": "Tamil"},
    }
    return language_configs.get(language_code, language_configs["en-IN"])


def _pick_tts_voice_for_language(language_code: str) -> str:
    if language_code == "en-IN":
        return "anushka"
    return "anushka"


def _fallback_greeting_text(language_code: str, persona_name: str) -> str:
    if language_code == "hi-IN":
        return f"नमस्ते! मेरा नाम {persona_name} है। मैं आपकी कैसे मदद करूँ?"
    if language_code == "mr-IN":
        return f"नमस्कार! माझं नाव {persona_name} आहे. मी तुमची कशी मदत करू?"
    if language_code == "gu-IN":
        return f"નમસ્તે! મારું નામ {persona_name} છે. હું તમારી કેવી રીતે મદદ કરી શકું?"
    if language_code == "te-IN":
        return f"నమస్తే! నా పేరు {persona_name}. నేను మీకు ఎలా సహాయం చేయగలను?"
    if language_code == "ta-IN":
        return f"வணக்கம்! என் பெயர் {persona_name}. நான் உங்களுக்கு எப்படி உதவலாம்?"
    return f"Hello! My name is {persona_name}. How can I help you today?"


def _fallback_away_checkin_text(language_code: str) -> str:
    if language_code == "hi-IN":
        return "क्षमा करें, मुझे आपकी आवाज़ नहीं मिल रही है। क्या आप मुझे सुन पा रहे हैं?"
    if language_code == "mr-IN":
        return "क्षमस्व, मला तुमचा आवाज ऐकू येत नाहीये. तुम्ही मला ऐकू शकता का?"
    if language_code == "gu-IN":
        return "માફ કરશો, મને તમારો અવાજ નથી સંભળાઈ રહ્યો. શું તમે મને સાંભળી શકો છો?"
    if language_code == "te-IN":
        return "క్షమించండి, మీ వాయిస్ నాకు వినిపించడం లేదు. మీరు నన్ను వినగలుగుతున్నారా?"
    if language_code == "ta-IN":
        return "மன்னிக்கவும், உங்கள் குரல் எனக்குக் கேட்கவில்லை. நான் பேசுவது உங்களுக்குக் கேட்கிறதா?"
    return "Sorry, I can't hear you. Are you still there?"


def _fallback_away_farewell_text(language_code: str) -> str:
    if language_code == "hi-IN":
        return "मैं कॉल रख रही हूँ। धन्यवाद।"
    if language_code == "mr-IN":
        return "मी कॉल ठेवत आहे. धन्यवाद!"
    if language_code == "gu-IN":
        return "હું કોલ રાખું છું. આભાર!"
    if language_code == "te-IN":
        return "నేను కాల్ రాఖుతున్నాను. ధన్యవాదాలు!"
    if language_code == "ta-IN":
        return "நான் கால் வைத்துவிட்டேன். நன்றி!"
    return "I'm hanging up the call. Thank you."


def _transfer_notice_text(language_code: str) -> str:
    if language_code == "hi-IN":
        return "मैं आपको हमारी हिंदी रिसेप्शनिस्ट से जोड़ रही हूँ। कृपया प्रतीक्षा करें।"
    if language_code == "mr-IN":
        return "मी तुम्हाला आमच्या मराठी रिसेप्शनिस्टकडे जोडत आहे. कृपया थांबा."
    if language_code == "gu-IN":
        return "હું તમને અમારી ગુજરાતી રિસેપ્શનિસ્ટ સાથે જોડું છું. કૃપા કરીને રાહ જુઓ."
    if language_code == "te-IN":
        return "నేను మిమ్మల్ని మా తెలుగు రిసెప్షనిస్ట్‌కి కనెక్ట్ చేస్తున్నాను. దయచేసి వేచిచూడండి."
    if language_code == "ta-IN":
        return "நான் உங்களை எங்கள் தமிழ் ரிசப்ஷனிஸ్டுடன் இணைக்கிறேன். தயவுசெய்து காத்திருக்கவும்."
    return "I am transferring you to our English receptionist. Please wait."


async def _delete_room_best_effort(ctx: JobContext, *, timeout_s: float = 10.0, reason: str = "") -> None:
    try:
        request = api.DeleteRoomRequest(room=ctx.room.name)
        task = asyncio.create_task(ctx.api.room.delete_room(request))
        await asyncio.wait_for(asyncio.shield(task), timeout=timeout_s)
        logger.info(f"Room deleted (reason={reason})")
    except asyncio.TimeoutError:
        logger.warning(f"Room delete still in progress after {timeout_s:.1f}s (reason={reason})")
    except Exception as e:
        logger.error(f"Room delete failed (reason={reason}): {e}")


def _session_llm(session: AgentSession):
    llm = getattr(session, "llm", None) or getattr(session, "_llm", None)
    if llm is None or not hasattr(llm, "chat"):
        # This fallback gets called if the session doesn't have an LLM but we expect one.
        # But here we can't reliably build one from config, so we will return None.
        pass
    return llm


async def _llm_one_shot(session: AgentSession, system_prompt: str) -> str:
    llm = _session_llm(session)
    if not llm:
        return ""
    chat_ctx = ChatContext(
        [
            ChatMessage(
                type="message",
                role="system",
                content=[system_prompt],
            )
        ]
    )

    response_text = ""
    async with llm.chat(chat_ctx=chat_ctx) as stream:
        async for chunk in stream:
            if not chunk:
                continue
            content = getattr(chunk.delta, "content", None) if hasattr(chunk, "delta") else str(chunk)
            if content:
                response_text += content

    return response_text.strip()


async def configure_agent_for_language(agent, session, language_code, config):    
    print(f"Configuring agent for language: {language_code}") 
    lang_config = _get_language_config(language_code)
        
    language_instruction = f"""    
    You must respond ONLY in {lang_config['language_name']} using its native script.    
    Use a modern, urban, youthful speaking style — casual, friendly, fun, and natural.    
    Your tone should sound like how young people actually talk in cities today:    
    • relaxed and conversational      
    • light slang allowed (only from {lang_config['language_name']})      
    • short, natural sentences      
    • playful vibe when appropriate      
    Do NOT use formal or bookish language.    
    Do NOT sound robotic or overly polite.    
    Avoid English words unless absolutely necessary.    
    Even if the user types in English or mixed language, you MUST reply ONLY in {lang_config['language_name']}.    
    Stay consistent with this tone throughout the entire conversation.    
    Remember: Do not use asterisks or any special formatting characters in your response.
    """    
        
    updated_instructions = getattr(agent, "agent_prompt", "") + "\n" + language_instruction    
        
    await agent.update_instructions(updated_instructions)    
    logger.info(f"✅ Updated agent instructions for {lang_config['language_name']}")    

    try:
        greeting_prompt = (
            f"Reply ONLY in {lang_config['language_name']} using native script. "
            "No asterisks or special formatting. Casual, friendly, urban tone. "
            f"Introduce yourself as {config.persona_name} and ask how you can help. "
            "Keep it to 1-2 short sentences."
        )
        greeting_text = await _llm_one_shot(session, greeting_prompt)
        if not greeting_text:
            greeting_text = _fallback_greeting_text(language_code, config.persona_name)
    except Exception as e:
        logger.error(f"Greeting generation failed: {e}")
        greeting_text = _fallback_greeting_text(language_code, config.persona_name)

    await say_and_cleanup_tts(session, greeting_text)
    logger.info("✅ Greeting spoken")


async def handle_user_away_state(session, agent, language_code, ctx):    
    """Handle user away state with check-in and farewell"""    
    async def check_and_close():    
        try:    
            language_name = _get_language_config(language_code)["language_name"]
            checkin_prompt = (
                f"Reply ONLY in {language_name} using native script. "
                "Generate a brief, friendly message to check if the user is still there. "
                "Keep it natural and conversational. Respond in one sentence only."
            )
            checkin_text = await _llm_one_shot(session, checkin_prompt)
            await say_and_cleanup_tts(session, checkin_text or _fallback_away_checkin_text(language_code))
        except Exception as e:    
            logger.error(f"AI checkin failed: {e}")    
            await say_and_cleanup_tts(session, _fallback_away_checkin_text(language_code))
                          
        call_should_end = True    
                
        def on_state_change(state_event):    
            nonlocal call_should_end    
            if state_event.new_state in ["speaking", "listening"]:    
                call_should_end = False    
                    
        session.on("user_state_changed", on_state_change)    
        await asyncio.sleep(2)    
        session.off("user_state_changed", on_state_change)    
                
        if call_should_end:    
            try:    
                language_name = _get_language_config(language_code)["language_name"]
                farewell_prompt = (
                    f"Reply ONLY in {language_name} using native script. "
                    "Generate a brief, polite farewell for ending a call when the user is not responding. "
                    "Keep it natural and conversational. Respond in one sentence only."
                )
                farewell_text = await _llm_one_shot(session, farewell_prompt)
                await say_and_cleanup_tts(session, farewell_text or _fallback_away_farewell_text(language_code))
            except Exception as e:    
                logger.error(f"AI farewell failed: {e}")    
                await say_and_cleanup_tts(session, _fallback_away_farewell_text(language_code))

            try:
                await asyncio.wait_for(session.aclose(), timeout=3.0)
            except asyncio.TimeoutError:
                logger.warning("Session close timed out while ending call")
            except Exception as e:
                logger.error(f"Session close failed while ending call: {e}")

            await _delete_room_best_effort(ctx, timeout_s=10.0, reason="user-away")
                
    asyncio.create_task(check_and_close())    


def prewarm(proc: JobProcess) -> None:
    """Preload heavyweight models once per worker process."""
    if settings.TURN_DETECTION_MODE == "vad":
        proc.userdata["vad"] = AdapterFactory.get_vad()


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
    config: Optional[AgentConfig] = await fetch_agent_config(str(agent_id))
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

    # === IVR PHASE ===
    supported_langs = config.supported_languages or ["en-IN"]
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

    ivr_session = AgentSession(
        tts=AdapterFactory.get_tts(config, config.default_language, config.tts_voice),
        allow_interruptions=True,
    )
    ivr_agent = IVRAgent()

    language_selected = False
    selected_language = None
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
        nonlocal language_selected, selected_language, ivr_speaking, selected_by_dtmf

        digit = dtmf_event.digit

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

    last_ivr_state: Optional[str] = None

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

    session: Optional[AgentSession] = AgentSession(**session_kwargs)

    agent = PluggableAgent(config=config, context_data=context_data, job_context=ctx)

    def on_user_state_changed(event):
        if event.new_state == "away":
            logger.info("User is away, checking in...")
            asyncio.create_task(handle_user_away_state(session, agent, selected_language, ctx))

    session.on("user_state_changed", on_user_state_changed)

    last_agent_state: Optional[str] = None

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
    await configure_agent_for_language(agent, session, selected_language, config)

    async def write_transcript() -> None:
        """Shutdown callback: flush transcript then clean up."""
        outcome = call_metadata.get("outcome", "COMPLETED")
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
            load_fnc=lambda *args: 0.0,
        )
    )
