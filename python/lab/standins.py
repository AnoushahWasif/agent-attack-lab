"""Two things the browser can't do, replaced before anything imports MCP. Browser only: the normal
Python run that results are compared with doesn't use this file.

- MCP imports `cryptography`, which crashes in the browser. Nothing here encrypts anything, so an
  empty package takes its place. It notes any use, and the runner refuses results that made one.
- MCP runs ordinary (not async) tools on threads. A tab has none, so they run where they are.
  Without this every tool fails, and an attack that can't run looks like one that was stopped.
"""

import importlib.machinery
import sys

used: list[str] = []


class _NotHere:
    def __init__(self, *args, **kwargs):
        pass

    def derive(self, secret: bytes) -> bytes:
        # MCP prepares a key when a server starts, whether or not it ever encrypts with it.
        return bytes(32)

    def __getattr__(self, name: str):
        used.append(name)
        raise RuntimeError(f"cryptography isn't available in the browser (asked for {name})")


class _NeverRaised(Exception):
    pass


class _EmptyPackage:
    def find_spec(self, name, path=None, target=None):
        if name.partition(".")[0] == "cryptography":
            return importlib.machinery.ModuleSpec(name, self, is_package=True)
        return None

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        def attribute(name: str):
            if name.startswith("__"):
                raise AttributeError(name)
            return _NeverRaised if name.startswith("Invalid") else _NotHere

        module.__getattr__ = attribute


def install() -> None:
    sys.meta_path.insert(0, _EmptyPackage())
    import anyio.to_thread

    async def run_here(func, *args, **options):
        return func(*args)

    anyio.to_thread.run_sync = run_here
