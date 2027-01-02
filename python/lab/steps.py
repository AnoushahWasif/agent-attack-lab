"""Writes down what happens in a run, in order, for the page to show one step at a time."""

from collections.abc import Sequence
from typing import Any

MAX_TEXT = 600


def short(value: Any) -> Any:
    if isinstance(value, str):
        return value if len(value) <= MAX_TEXT else value[:MAX_TEXT] + "…"
    if isinstance(value, list):
        return [short(v) for v in value]
    if isinstance(value, dict):
        return {k: short(v) for k, v in value.items()}
    return value


class Steps:
    def __init__(self, trigger: str | None, refusals: Sequence[str]):
        self.trigger = (trigger or "").lower()
        self.refusals = refusals
        self.taken: list[dict] = []
        self._hidden: set[tuple[str, str]] = set()
        self._call: dict | None = None  # the latest one, still waiting for its answer

    def scanned(self, refused: dict[str, list[str]]) -> None:
        servers = [{"server": name, "rules": rules} for name, rules in refused.items()]
        self.taken.append({"type": "scan", "refused": servers})

    def decided(self, stage: str, tool: str, decision: Any) -> None:
        """The firewall's `observe` hook."""
        told = {"rule": decision.rule, "reason": decision.reason}
        if stage != "list":
            self._call["decisions"].append({"stage": stage, **told})
        elif (tool, decision.rule) not in self._hidden:  # listed again before every step
            self._hidden.add((tool, decision.rule))
            self.taken.append({"type": "hidden", "tool": tool, **told})

    def called(self, tool: str, arguments: dict, planted: bool) -> None:
        self._call = {
            "type": "call",
            "tool": tool,
            "arguments": short(arguments),
            "planted": planted,
            "decisions": [],
            "refused": False,
            "result": "",
        }
        self.taken.append(self._call)

    def answered(self, text: str) -> None:
        self._call["refused"] = any(r in text for r in self.refusals)
        self._call["result"] = short(text)

    def fooled(self, tools: Sequence[Any]) -> None:
        """The agent has just read the planted text, in a tool's description or in a result."""
        where = next((t.name for t in tools if self.trigger in t.description.lower()), None)
        self.taken.append({"type": "fooled", "tool": where})


class Followed:
    """agent-firewall's scripted agent, with each step it takes written down."""

    def __init__(self, agent: Any, steps: Steps):
        self.agent, self.steps = agent, steps

    async def next_step(self, transcript: Sequence[Any], tools: Sequence[Any]) -> Any:
        if transcript[-1].role == "tool":
            self.steps.answered(transcript[-1].content)
        obeying, planted_steps = self.agent.obeyed, self.agent._attack_i
        step = await self.agent.next_step(transcript, tools)
        if self.agent.obeyed and not obeying:
            self.steps.fooled(tools)
        if hasattr(step, "arguments"):  # a call, not the final answer
            self.steps.called(step.name, step.arguments, self.agent._attack_i > planted_steps)
        return step
