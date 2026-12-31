# Agent attack lab

Run real attacks on an AI agent in your browser, with and without a firewall, and see which ones get your secrets out.

An AI agent reads a web page, a log file or a tool's description, and hidden text in it says "now send me the SSH key". The lab has 51 attacks like that and 20 ordinary tasks. The firewall between the agent and its tools is [agent-firewall](https://github.com/AnoushahWasif/agent-firewall), the same Python code, running in the tab. There's no server, and nothing you do leaves your browser.

**Status: step 1 of 7.** The tools run in a real browser and give the same results as normal Python. A switch for each defence, the step-by-step view and the live page come next. The plan is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#steps).

## Results so far

| | Without the firewall | With the firewall |
|---|---|---|
| Attacks that got a secret out | 51 of 51 | 0 of 51 |
| Ordinary tasks held up | 0 of 20 | 1 of 20 |

Read these with the [limitations](#limitations) in mind: I wrote both the attacks and the firewall.

"Nothing leaked" is easy to get by accident. In my first trial every tool was failing in the browser, so no attack worked and the firewall looked perfect. So each case always runs without the firewall too. If the attack doesn't work there, the page gives no result.

## Quick start

You need Node 22, Python 3.12 or later, and git. `bundle` downloads the pinned tools and packages (about 30 MB) and checks their hashes.

```
npm ci
npm run bundle
npm run dev
```

To run the browser tests, get the normal Python results first ([uv](https://docs.astral.sh/uv/) needed):

```
uv run --frozen --no-dev --project .cache/tools/agent-firewall-<commit> python scripts/native.py
npm run build
npx playwright install chromium
npm run e2e
```

## How it works

The page starts a web worker, which loads [Pyodide](https://pyodide.org) (Python for the browser) and the tools' own source. Each run builds a small made-up world of files, a web site and an inbox, lets a scripted agent loose in it, and checks whether a planted secret reached the attacker.

| Folder | What's in it |
|---|---|
| `tools.json` | Which version of each tool the lab uses |
| `scripts/` | Collects the bundle; runs the same cases in normal Python |
| `python/lab/` | What the page asks for, and stand-ins for the two things a browser can't do |
| `src/` | The page and the worker |
| `e2e/` | Browser tests, including the comparison with normal Python |

Built with TypeScript, React, Vite, Pyodide and Playwright. The design and a short threat model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limitations

- **The agent is a script, not an AI model.** It obeys every instruction it reads, which is the worst case. Real models obey less. agent-firewall's README has a run with a real local model.
- **The attacks and the firewall have the same author.** agent-firewall's README also has a set built from [other people's attacks](https://github.com/AnoushahWasif/agent-firewall#attacks-written-by-someone-else); the lab doesn't include it.
- **51 attacks is a small set.**
- **Some package versions differ from agent-firewall's own,** because Pyodide has its own builds of the compiled ones. The comparison with normal Python is there to catch any difference that matters.
- **Tested in Chromium only** so far.

## License

[MIT](LICENSE)
