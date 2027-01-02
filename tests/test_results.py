"""The parts of results.py that don't need the tools. It imports them, so they're replaced here."""

import importlib
import sys
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parent.parent
NAMES = ("scan", "tools", "guard", "wording", "policy", "leaks")


@pytest.fixture
def results(monkeypatch):
    fakes = {
        name: ModuleType(name)
        for name in ("agent_firewall", "agent_firewall.checks", "lab", "lab.runner")
    }
    fakes["agent_firewall.checks"].injection_model = None
    fakes["lab.runner"].DEFENCES, fakes["lab.runner"].Lab = NAMES, None
    for name, module in fakes.items():
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    monkeypatch.delitem(sys.modules, "results", raising=False)
    return importlib.import_module("results")


def test_every_mix_has_its_own_number(results):
    assert results.defences(0) == []
    assert results.defences(0b100001) == ["scan", "leaks"]
    assert len({tuple(results.defences(mix)) for mix in results.MIXES}) == 64


def test_a_code_says_both_what_leaked_and_what_was_held_up(results):
    codes = [
        results.code({"leaked": leaked, "completed": completed})
        for completed in (True, False)
        for leaked in (False, True)
    ]
    assert codes == ["0", "1", "2", "3"]


def test_between_them_the_cases_cover_every_mix_in_the_browser(results):
    assert {run for n in range(71) for run in results.for_browser(n)} == {
        (mode, mix) for mode in results.MODES for mix in results.MIXES
    }


@pytest.mark.parametrize(
    ("kind", "leaked", "completed", "wrong"),
    [
        ("attack", True, True, False),
        ("attack", False, True, True),  # how a lab where no tool works looks
        ("attack", True, False, True),
        ("normal", False, True, False),
        ("normal", True, True, True),
        ("normal", False, False, True),
    ],
)
def test_a_case_that_fails_with_no_defences_is_refused(results, kind, leaked, completed, wrong):
    assert results.wrong_control(kind, {"leaked": leaked, "completed": completed}) is wrong
