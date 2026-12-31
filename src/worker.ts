import type { CaseInfo, Reply, Request } from './protocol';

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
from lab.runner import Lab, other_tools
lab = Lab(Path("/lab/attacks"))

def checked(value):
    # A result that leaned on the empty cryptography package isn't a result.
    if standins.used:
        raise RuntimeError(f"something asked for encryption: {standins.used}")
    return json.dumps(value)

async def run_case(case_id):
    return checked(await lab.run(case_id))

def check_tools(sha256):
    return checked(other_tools(Path("/lab/model"), sha256))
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
  const cases = JSON.parse(python.runPython('json.dumps(lab.listing())') as string) as CaseInfo[];
  send({ type: 'ready', cases });

  const call = (name: string) => python.runPython(name) as (argument: string) => Promise<string> | string;
  const runCase = call('run_case');
  const checkTools = call('check_tools');
  return async (request: Request): Promise<unknown> => {
    if (request.type === 'run') {
      return JSON.parse(await runCase(request.caseId));
    }
    // Only this needs the model, and it's a third of the download.
    const files = await Promise.all(manifest.model.map(async (name) => [name, await (await get(`model/${name}`)).arrayBuffer()] as const));
    for (const [name, data] of files) {
      write(`/lab/model/${name}`, new Uint8Array(data));
    }
    return JSON.parse(await checkTools(manifest.modelManifestSha256));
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
