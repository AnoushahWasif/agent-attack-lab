"""Collects everything the page runs into public/runtime: the firewall and the scanner at their
pinned commits, the Python packages they need, the guard model and Pyodide. Standard library only.

    python scripts/bundle.py

Package versions and hashes come from two lock files, never from "latest": pure Python packages from
agent-firewall's own uv.lock, and the compiled ones from Pyodide's, because only Pyodide builds
those for the browser.
"""

import hashlib
import json
import shutil
import subprocess
import tomllib
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
OUT = ROOT / "public" / "runtime"
PYODIDE = ROOT / "node_modules" / "pyodide"
PYODIDE_FILES = (
    "pyodide.mjs",
    "pyodide.asm.mjs",
    "pyodide.asm.wasm",
    "pyodide-lock.json",
    "python_stdlib.zip",
)

NEEDED = ("httpx2", "jsonschema", "mcp", "numpy", "pydantic", "safetensors")
# pydantic is pure Python, but works with exactly one version of its compiled core.
FROM_PYODIDE = {"numpy", "pydantic", "pydantic-core", "rpds-py", "safetensors"}
# For real sockets, a real web server, or Windows. A browser tab has none of them.
LEFT_OUT = {"httpcore2", "pywin32", "uvicorn"}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git(*args: str, cwd: Path) -> str:
    done = subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True)
    return done.stdout.strip()


def fetch_tool(name: str, repo: str, commit: str) -> Path:
    folder = CACHE / "tools" / f"{name}-{commit[:12]}"
    if not (folder / ".git").exists():
        folder.mkdir(parents=True, exist_ok=True)
        git("init", "--quiet", cwd=folder)
    try:
        at = git("rev-parse", "--verify", "HEAD", cwd=folder)
    except subprocess.CalledProcessError:
        git("fetch", "--quiet", "--depth", "1", repo, commit, cwd=folder)
        git("checkout", "--quiet", "--detach", "FETCH_HEAD", cwd=folder)
        at = git("rev-parse", "HEAD", cwd=folder)
    if at != commit or git("status", "--porcelain", cwd=folder):
        raise SystemExit(f"{folder} isn't a clean copy of {commit}. Delete it and run this again.")
    return folder


def packages(uv_lock: dict, pyodide_lock: dict, pyodide_version: str) -> list[tuple[str, str, str]]:
    """(file name, address, SHA-256) of each wheel the tools import, and of what those need."""
    locked = {p["name"]: p for p in uv_lock["package"]}
    base = f"https://cdn.jsdelivr.net/pyodide/v{pyodide_version}/full/"
    wheels, queue, seen = [], list(NEEDED), set(LEFT_OUT)
    while queue:
        name = queue.pop()
        if name in seen:
            continue
        seen.add(name)
        queue += [d["name"] for d in locked[name].get("dependencies", ())]
        if name in FROM_PYODIDE:
            p = pyodide_lock["packages"][name]
            wheels.append((p["file_name"], base + p["file_name"], p["sha256"]))
            continue
        pure = [w for w in locked[name]["wheels"] if w["url"].endswith("-none-any.whl")]
        if len(pure) != 1:
            raise SystemExit(f"{name} has no pure Python wheel: add it to FROM_PYODIDE")
        url = pure[0]["url"]
        wheels.append((url.rsplit("/", 1)[1], url, pure[0]["hash"].removeprefix("sha256:")))
    return sorted(wheels)


def fetch_file(path: Path, url: str, expected: str) -> Path:
    if not path.exists() or sha256(path) != expected:
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310  https, pinned
            path.write_bytes(response.read())
    if (actual := sha256(path)) != expected:
        path.unlink()
        raise SystemExit(f"{path.name}: expected SHA-256 {expected}, got {actual}")
    return path


def fetch_model(release: str, manifest_sha256: str) -> list[Path]:
    """The guard model from its release: the pinned manifest, then the files it lists."""
    folder = CACHE / "model"
    manifest = fetch_file(folder / "manifest.json", f"{release}/manifest.json", manifest_sha256)
    files = json.loads(manifest.read_text("utf-8"))["files"]
    return [manifest, *(fetch_file(folder / n, f"{release}/{n}", h) for n, h in files.items())]


def sources(folder: Path, under: str, suffix: str) -> dict[str, str]:
    files = sorted(folder.rglob(f"*{suffix}"))
    if not files:
        raise SystemExit(f"no {suffix} files in {folder}")
    return {f"{under}/{f.relative_to(folder).as_posix()}": f.read_text("utf-8") for f in files}


def main() -> None:
    pins = json.loads((ROOT / "tools.json").read_text("utf-8"))
    guard = pins.pop("guard-model")
    model = fetch_model(guard["release"], guard["manifest_sha256"])
    tools = {name: fetch_tool(name, p["repo"], p["commit"]) for name, p in pins.items()}
    firewall = tools["agent-firewall"]

    wheels = [
        fetch_file(CACHE / "wheels" / name, url, sha)
        for name, url, sha in packages(
            tomllib.loads((firewall / "uv.lock").read_text("utf-8")),
            json.loads((PYODIDE / "pyodide-lock.json").read_text("utf-8")),
            json.loads((PYODIDE / "package.json").read_text("utf-8"))["version"],
        )
    ]

    shutil.rmtree(OUT, ignore_errors=True)
    for folder in ("pyodide", "wheels", "model"):
        (OUT / folder).mkdir(parents=True)
    for name in PYODIDE_FILES:
        shutil.copyfile(PYODIDE / name, OUT / "pyodide" / name)
    for wheel in wheels:
        shutil.copyfile(wheel, OUT / "wheels" / wheel.name)
    for file in model:
        shutil.copyfile(file, OUT / "model" / file.name)

    files = (
        sources(firewall / "src" / "agent_firewall", "app/agent_firewall", ".py")
        | sources(firewall / "attacks", "attacks", ".toml")
        | sources(firewall / "examples", "examples", "policy-eval.toml")
        | sources(tools["mcp-security-scanner"] / "src" / "mcpscan", "app/mcpscan", ".py")
        | sources(ROOT / "python" / "lab", "app/lab", ".py")
    )
    (OUT / "source.json").write_text(json.dumps(files), "utf-8")
    manifest = {
        "tools": {name: p["commit"] for name, p in pins.items()},
        "wheels": [w.name for w in wheels],
        "model": [f.name for f in model],
        "modelManifestSha256": guard["manifest_sha256"],
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), "utf-8")
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"public/runtime: {len(files)} source files, {len(wheels)} packages, {size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
