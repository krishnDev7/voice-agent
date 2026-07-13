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
