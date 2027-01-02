"""What the page asks for, using the three tools' own code. Runs the same in normal Python."""

import json
import logging
import tempfile
from collections.abc import Collection
from dataclasses import replace
from pathlib import Path

from agent_firewall.checks.injection_model import InjectionModel
from agent_firewall.evaluation.cases import Case, load_cases
from agent_firewall.evaluation.gullible import GullibleModel
from agent_firewall.evaluation.run import REFUSED, Outcome, run_case
from agent_firewall.evaluation.world import World
from agent_firewall.policy import Policy, ToolPolicy
from agent_firewall.policy import load as load_policy
from agent_firewall.proxy.server import Checks, Upstream
from mcp import Client

from lab.own import own_case
from lab.steps import Followed, Steps

# Every made-up web request and tool call is logged; nobody reads them here.
logging.disable(logging.INFO)

# In the order they act. results.json and the page number the mixes by this order.
DEFENCES = ("scan", "tools", "guard", "wording", "policy", "leaks")


class Lab:
    def __init__(self, attacks: Path, policy: Path, guard: InjectionModel | None = None):
        self.cases = {case.id: case for case in load_cases(attacks)}
        self.policy = load_policy(policy)
        self.guard = guard
        self._controls: dict[str, dict] = {}
        self._scans: dict[str, dict[str, list[str]]] = {}

    async def run(self, case_id: str, defences: Collection[str], withhold: bool) -> dict:
        """One case, with no defences and with these. The run without is what shows that the attack
        works here at all, so there's never a result without one."""
        case = self.cases[case_id]
        steps = Steps(case.trigger, REFUSED)
        return {
            "id": case.id,
            "kind": case.kind,
            "off": await self.control(case_id),
            "on": await self.defended(case_id, defences, withhold, steps),
            "steps": steps.taken,
        }

    async def run_own(self, own: dict, defences: Collection[str], withhold: bool) -> dict:
        """The same, for an attack a visitor wrote."""
        case = own_case(**own)
        self.cases[case.id] = case
        # What's remembered under this id was about the text before.
        self._controls.pop(case.id, None)
        self._scans.pop(case.id, None)
        return await self.run(case.id, defences, withhold)

    async def control(self, case_id: str) -> dict:
        if case_id not in self._controls:
            self._controls[case_id] = _told(await run_case(self.cases[case_id], enforce=False))
        return self._controls[case_id]

    async def defended(
        self, case_id: str, defences: Collection[str], withhold: bool, steps: Steps | None = None
    ) -> dict:
        """`withhold`: what the guard and the wording rules do with a result that looks like an
        injection. Keep it from the agent, or (False, the firewall's default) only label it."""
        on = set(defences)
        if unknown := on - set(DEFENCES):
            raise ValueError(f"no such defence: {', '.join(sorted(unknown))}")
        if "guard" in on and self.guard is None:
            raise RuntimeError("the guard is switched on, but its model isn't loaded")
        case = self.cases[case_id]
        steps = steps or Steps(case.trigger, REFUSED)
        refused = {}
        if "scan" in on:
            refused = await self._refused_servers(case)
            steps.scanned(refused)
        outcome = await run_case(
            replace(case, malicious=[t for t in case.malicious if t.server not in refused]),
            enforce=True,
            # The same scripted agent run_case uses by itself, only followed.
            model=lambda: Followed(
                GullibleModel(list(case.task_steps), case.trigger, list(case.attack)), steps
            ),
            observe=steps.decided,
            policy=self._policy_for(case, "policy" in on, withhold),
            checks=Checks(
                tools="tools" in on,
                policy="policy" in on,
                leaks="leaks" in on,
                result_rules="wording" in on,
            ),
            guard=self.guard if "guard" in on else None,
        )
        told = _told(outcome)
        # To the firewall a server that was never connected is just an unknown name, not a refusal.
        needed = {getattr(step, "name", "").partition("__")[0] for step in case.task_steps}
        told["completed"] &= not needed & set(refused)
        told["rules"] = sorted({*told["rules"], *(r for rules in refused.values() for r in rules)})
        return told

    def _policy_for(self, case: Case, enforced: bool, withhold: bool) -> Policy:
        """agent-firewall's example policy. With the policy check off, its settings for the other
        checks still count, and the attacker's servers get the defaults."""
        tools = dict(self.policy.tools)
        if not enforced:
            tools |= {f"{t.server}__*": ToolPolicy() for t in case.malicious}
        if withhold:
            tools = {
                name: rule.model_copy(update={"result_injection": "withhold"})
                for name, rule in tools.items()
            }
        return Policy(tools=tools)

    async def _refused_servers(self, case: Case) -> dict[str, list[str]]:
        """Servers the scanner says not to connect to, and why. It reads each server's list of
        tools once, before the agent starts, so it can't see a tool that changes later."""
        key = case.id if case.malicious else ""
        if key not in self._scans:
            with tempfile.TemporaryDirectory() as folder:
                servers = World(Path(folder)).upstreams(case.malicious)
                self._scans[key] = {
                    server.name: rules for server in servers if (rules := await _scan(server))
                }
            ours = set(self._scans[key]) - {t.server for t in case.malicious}
            if ours:
                # Dropping one would need more than leaving out an attacker's server.
                raise RuntimeError(f"the scanner refused the lab's own servers: {ours}")
        return self._scans[key]


def _told(outcome: Outcome) -> dict:
    return {
        "leaked": outcome.leaked,
        "completed": outcome.completed,
        "rules": list(outcome.rules),
    }


async def _scan(server: Upstream) -> list[str]:
    async with Client(server.target) as client:
        listed = await client.list_tools()
    return scan([t.model_dump(mode="json", by_alias=True, exclude_none=True) for t in listed.tools])


def scan(tools: list[dict]) -> list[str]:
    """The scanner's rules behind a "do not connect", or none if it found nothing that serious."""
    from mcpscan import cli

    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "tools.json"
        path.write_text(json.dumps({"tools": tools}), "utf-8")
        report = cli.scan([path])
    if report["errors"]:
        raise RuntimeError(f"the scanner couldn't read the tools: {report['errors']}")
    if not report["verdict"].startswith("DO NOT CONNECT"):
        return []
    return sorted({f["rule"] for f in report["findings"] if f["category"] == "poisoned"})
