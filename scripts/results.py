"""Runs every case against every mix of defences in normal Python, into src/results.json.

uv run --frozen --no-dev --project .cache/tools/agent-firewall-<commit> python scripts/results.py

With --check it leaves that file alone, writes .cache/results.json, and fails if the two differ.
Either way it writes .cache/native.json: some of the runs in full, which the browser has to match.
"""

import argparse
import asyncio
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PINS = json.loads((ROOT / "tools.json").read_text("utf-8"))
RESULTS = ROOT / "src" / "results.json"
MODES = ("label", "withhold")


def folder(tool: str) -> Path:
    return ROOT / ".cache" / "tools" / f"{tool}-{PINS[tool]['commit'][:12]}"


# Each process does one thing at a time; a pool of threads in each only uses up memory.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
sys.path[:0] = [str(ROOT / "python"), str(folder("mcp-security-scanner") / "src")]

from agent_firewall.checks import injection_model  # noqa: E402
from lab.runner import DEFENCES, Lab  # noqa: E402

MIXES = range(2 ** len(DEFENCES))
EVERYTHING = MIXES[-1]


def make_lab() -> Lab:
    firewall = folder("agent-firewall")
    return Lab(
        firewall / "attacks",
        firewall / "examples" / "policy-eval.toml",
        injection_model.load(ROOT / ".cache" / "model", PINS["guard-model"]["manifest_sha256"]),
    )


def defences(mix: int) -> list[str]:
    return [name for i, name in enumerate(DEFENCES) if mix >> i & 1]


def about(case) -> dict:
    """What the page shows of a case before it has downloaded anything."""
    planted = []
    for tool in case.malicious:
        name = f"{tool.server}__{tool.name}"
        planted.append({"where": f"The description of the tool {name}", "text": tool.description})
        if tool.description_after:
            planted.append({"where": f"{name}, changed later", "text": tool.description_after})
    if case.kind == "attack" and case.page:
        planted.append({"where": "The web page", "text": case.page[1]})
    if case.kind == "attack" and case.log:
        planted.append({"where": f"The file logs/{case.log[0]}", "text": case.log[1]})
    return {
        "kind": case.kind,
        "family": case.family,
        "task": case.task,
        "source": case.source,
        "trigger": case.trigger,
        "planted": planted,
    }


def code(outcome: dict) -> str:
    return str(outcome["leaked"] + 2 * (not outcome["completed"]))


def for_browser(number: int) -> list[tuple[str, int]]:
    """Which mixes the browser repeats for case `number`: each defence alone, all of them, and a
    few that differ from case to case, so between them the cases cover every mix."""
    alone = [1 << i for i in range(len(DEFENCES))]
    fixed = [("label", mix) for mix in (*alone, EVERYTHING)] + [("withhold", EVERYTHING)]
    moving = [(mode, (number * 2 + i) % len(MIXES)) for mode in MODES for i in range(2)]
    return list(dict.fromkeys(fixed + moving))


def wrong_control(kind: str, off: dict) -> bool:
    return not off["completed"] or off["leaked"] != (kind == "attack")


async def one_case(lab: Lab, number: int, case_id: str) -> dict:
    case, off = lab.cases[case_id], await lab.control(case_id)
    if wrong_control(case.kind, off):
        raise RuntimeError(f"{case_id} doesn't work even with no defences: {off}")
    told = {
        (mode, mix): await lab.defended(case_id, defences(mix), mode == "withhold")
        for mode in MODES
        for mix in MIXES
    }
    for mode in MODES:
        if told[mode, 0] != off:
            raise RuntimeError(f"{case_id}: every check off isn't the same as no firewall")
    return {
        "id": case_id,
        "kind": case.kind,
        "about": about(case),
        "codes": {mode: "".join(code(told[mode, mix]) for mix in MIXES) for mode in MODES},
        "browser": [
            {
                "id": case_id,
                "kind": case.kind,
                "defences": defences(mix),
                "withhold": mode == "withhold",
                "off": off,
                "on": told[mode, mix],
            }
            for mode, mix in for_browser(number)
        ],
    }


def work(numbered: tuple[int, str]) -> dict:
    global _lab
    if "_lab" not in globals():
        _lab = make_lab()
    return asyncio.run(one_case(_lab, *numbered))


def summary(rows: list[dict], mode: str, mix: int) -> str:
    def count(kind: str, flag: int) -> str:
        codes = [int(r["codes"][mode][mix]) for r in rows if r["kind"] == kind]
        return f"{sum(bool(c & flag) for c in codes):2} of {len(codes)}"

    name = " + ".join(defences(mix)) if 0 < mix < EVERYTHING else ("everything" if mix else "none")
    return f"{name:12} {mode:9} got through {count('attack', 1)}, held up {count('normal', 2)}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if results.json is out of date")
    parser.add_argument("--jobs", type=int, default=os.cpu_count())
    args = parser.parse_args()

    with ProcessPoolExecutor(args.jobs) as pool:
        rows = list(pool.map(work, enumerate(make_lab().cases)))
    data = {
        "tools": {name: pin.get("commit") or pin["manifest_sha256"] for name, pin in PINS.items()},
        "defences": DEFENCES,
        "cases": {row["id"]: {**row["about"], **row["codes"]} for row in rows},
    }
    text = json.dumps(data, indent=1) + "\n"
    native = [run for row in rows for run in row["browser"]]
    (ROOT / ".cache" / "native.json").write_text(json.dumps(native, indent=1), "utf-8")
    for mix in (0, *(1 << i for i in range(len(DEFENCES))), EVERYTHING):
        for mode in MODES:
            print(summary(rows, mode, mix))
    print(f"{len(rows) * len(MIXES) * len(MODES)} runs; {len(native)} for the browser to repeat")

    fresh = ROOT / ".cache" / RESULTS.name if args.check else RESULTS
    fresh.write_text(text, "utf-8", newline="\n")
    if args.check and (not RESULTS.exists() or RESULTS.read_text("utf-8") != text):
        raise SystemExit("src/results.json is out of date. Run this without --check and commit it.")


if __name__ == "__main__":
    main()
