from livekit.agents import Agent


class IVRAgent(Agent):
    """Minimal IVR agent for language selection via DTMF. No domain logic."""

    def __init__(self) -> None:
        super().__init__(
            instructions="You are an IVR system that presents language options and handles DTMF input.",
        )
