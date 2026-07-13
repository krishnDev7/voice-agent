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
