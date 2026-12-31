"""Runs every case in normal Python and writes what the browser has to match.

uv run --frozen --no-dev --project .cache/tools/agent-firewall-<commit> python scripts/native.py
"""

import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PINS = json.loads((ROOT / "tools.json").read_text("utf-8"))


def folder(tool: str) -> Path:
    return ROOT / ".cache" / "tools" / f"{tool}-{PINS[tool]['commit'][:12]}"


sys.path[:0] = [str(ROOT / "python"), str(folder("mcp-security-scanner") / "src")]

from lab.runner import Lab, other_tools  # noqa: E402


async def main() -> None:
    lab = Lab(folder("agent-firewall") / "attacks")
    rows = [await lab.run(case_id) for case_id in lab.cases]
    tools = other_tools(ROOT / ".cache" / "model", PINS["guard-model"]["manifest_sha256"])
    expected = {"rows": rows, "tools": tools}
    (ROOT / ".cache" / "native.json").write_text(json.dumps(expected, indent=1), "utf-8")
    leaked = [sum(r[side]["leaked"] for r in rows) for side in ("off", "on")]
    print(f"{len(rows)} cases; secrets out: {leaked[0]} without the firewall, {leaked[1]} with it")
    print(tools)


asyncio.run(main())
