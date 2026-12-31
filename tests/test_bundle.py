import hashlib
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import bundle

PURE = {"url": "https://files.example/{0}-1.0-py3-none-any.whl", "hash": "sha256:{0}"}


def package(name: str, *needs: str, wheels: list[dict] | None = None) -> dict:
    pure = {key: value.format(name) for key, value in PURE.items()}
    return {
        "name": name,
        "wheels": [pure] if wheels is None else wheels,
        "dependencies": [{"name": n} for n in needs],
    }


@pytest.fixture
def only_mcp(monkeypatch):
    monkeypatch.setattr(bundle, "NEEDED", ("mcp",))


def test_pure_packages_come_from_the_tools_lock_and_compiled_ones_from_pyodides(only_mcp):
    lock = {
        "package": [
            package("mcp", "uvicorn", "numpy", "anyio"),
            package("numpy", wheels=[]),
            package("anyio", "mcp"),
        ]
    }
    pyodide = {"packages": {"numpy": {"file_name": "numpy-wasm.whl", "sha256": "n"}}}

    assert bundle.packages(lock, pyodide, "9.9") == [
        ("anyio-1.0-py3-none-any.whl", "https://files.example/anyio-1.0-py3-none-any.whl", "anyio"),
        ("mcp-1.0-py3-none-any.whl", "https://files.example/mcp-1.0-py3-none-any.whl", "mcp"),
        ("numpy-wasm.whl", "https://cdn.jsdelivr.net/pyodide/v9.9/full/numpy-wasm.whl", "n"),
    ]


def test_a_new_compiled_dependency_stops_the_build(only_mcp):
    lock = {"package": [package("mcp", "fastthing"), package("fastthing", wheels=[])]}
    with pytest.raises(SystemExit, match="fastthing has no pure Python wheel"):
        bundle.packages(lock, {"packages": {}}, "9.9")


def test_a_file_with_the_wrong_hash_is_refused_and_not_kept(tmp_path):
    source = tmp_path / "source"
    source.write_bytes(b"changed on the server")
    path = tmp_path / "cache" / "tool.whl"
    with pytest.raises(SystemExit, match=r"tool\.whl: expected SHA-256 0000"):
        bundle.fetch_file(path, source.as_uri(), "0" * 64)
    assert not path.exists()


def test_a_damaged_cached_file_is_fetched_again(tmp_path):
    source, path = tmp_path / "source", tmp_path / "tool.whl"
    source.write_bytes(b"good")
    path.write_bytes(b"half a downl")
    bundle.fetch_file(path, source.as_uri(), hashlib.sha256(b"good").hexdigest())
    assert path.read_bytes() == b"good"
