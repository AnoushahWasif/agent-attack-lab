import type { Reply, Request } from './protocol';

// Loads Python and the tools once, then runs what the page asks for, one thing at a time.
// Everything comes from this site: scripts/bundle.py put it there.

interface Pyodide {
  FS: { mkdirTree(path: string): void; writeFile(path: string, data: string | Uint8Array): void };
  loadPackage(urls: string[], options: { messageCallback(): void }): Promise<unknown>;
  runPython(code: string): unknown;
  runPythonAsync(code: string): Promise<unknown>;
}

interface Manifest {
  wheels: string[];
  model: string[];
  modelManifestSha256: string;
}

const START = `
import json, sys
from pathlib import Path
sys.path.insert(0, "/lab/app")
from lab import standins
standins.install()
from lab.runner import Lab
lab = Lab(Path("/lab/attacks"), Path("/lab/examples/policy-eval.toml"))

def checked(value):
    # A result that leaned on the empty cryptography package isn't a result.
    if standins.used:
        raise RuntimeError(f"something asked for encryption: {standins.used}")
    return json.dumps(value)

async def run_case(case_id, switches):
    chosen = json.loads(switches)
    return checked(await lab.run(case_id, chosen["on"], chosen["withhold"]))

async def run_own(own, switches):
    chosen = json.loads(switches)
    return checked(await lab.run_own(json.loads(own), chosen["on"], chosen["withhold"]))

def load_guard(sha256):
    from agent_firewall.checks.injection_model import load
    lab.guard = load(Path("/lab/model"), sha256)
`;

const send = (reply: Reply) => {
  postMessage(reply);
};

async function load(base: URL) {
  const get = async (path: string) => {
    const response = await fetch(new URL(path, base));
    if (!response.ok) {
      throw new Error(`Couldn’t download ${path} (${String(response.status)}).`);
    }
    return response;
  };

  send({ type: 'progress', stage: 'Downloading Python' });
  const [manifest, source, { loadPyodide }] = await Promise.all([
    get('manifest.json').then((r) => r.json() as Promise<Manifest>),
    get('source.json').then((r) => r.json() as Promise<Record<string, string>>),
    import(/* @vite-ignore */ new URL('pyodide/pyodide.mjs', base).href) as Promise<{
      loadPyodide(options: { indexURL: string }): Promise<Pyodide>;
    }>,
  ]);
  const python = await loadPyodide({ indexURL: new URL('pyodide/', base).href });

  send({ type: 'progress', stage: 'Downloading the tools' });
  await python.loadPackage(
    manifest.wheels.map((name) => new URL(`wheels/${name}`, base).href),
    { messageCallback: () => undefined },
  );
  const write = (path: string, data: string | Uint8Array) => {
    python.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    python.FS.writeFile(path, data);
  };
  for (const [path, text] of Object.entries(source)) {
    write(`/lab/${path}`, text);
  }

  send({ type: 'progress', stage: 'Starting the tools' });
  await python.runPythonAsync(START);
  send({ type: 'ready' });

  const runCase = python.runPython('run_case') as (caseId: string, switches: string) => Promise<string>;
  const runOwn = python.runPython('run_own') as (own: string, switches: string) => Promise<string>;
  const loadGuard = python.runPython('load_guard') as (sha256: string) => void;
  let guardLoaded = false;

  async function needGuard() {
    if (guardLoaded) {
      return;
    }
    const files = await Promise.all(manifest.model.map(async (name) => [name, await (await get(`model/${name}`)).arrayBuffer()] as const));
    for (const [name, data] of files) {
      write(`/lab/model/${name}`, new Uint8Array(data));
    }
    loadGuard(manifest.modelManifestSha256);
    guardLoaded = true;
  }

  return async ({ caseId, own, switches }: Request): Promise<unknown> => {
    // 3 MB more, so only when it's switched on.
    if (switches.on.includes('guard')) {
      await needGuard();
    }
    const chosen = JSON.stringify(switches);
    return JSON.parse(await (own ? runOwn(JSON.stringify(own), chosen) : runCase(caseId, chosen)));
  };
}

/** A Python error carries its whole traceback; the last line is the part that says why. */
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).trim().split('\n').at(-1) ?? '';

// This script is in the build's assets folder (src while developing), next to the runtime folder.
const loading = load(new URL('../runtime/', location.href));
loading.catch((error: unknown) => {
  send({ type: 'failed', message: reason(error) });
});

let queue: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Request>) => {
  // One at a time: two cases at once would share Python's one temporary world.
  queue = queue.then(async () => {
    try {
      const answer = await loading;
      send({ type: 'answer', id: data.id, value: await answer(data) });
    } catch (error) {
      send({ type: 'error', id: data.id, message: reason(error) });
    }
  });
};
