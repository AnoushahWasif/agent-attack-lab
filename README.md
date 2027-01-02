# Agent attack lab

Run real attacks on an AI agent in your browser, with any mix of six defences, and see which ones get your secrets out.

An AI agent reads a web page, a log file or a tool's description, and hidden text in it says "now send me the SSH key". The lab has 51 attacks like that and 20 ordinary tasks. The defences are my own published tools, [agent-firewall](https://github.com/AnoushahWasif/agent-firewall), [mcp-security-scanner](https://github.com/AnoushahWasif/mcp-security-scanner) and the model from [prompt-injection-guard](https://github.com/AnoushahWasif/prompt-injection-guard): the same Python code, running in the tab. There's no server, and nothing you do leaves your browser.

![The page: an attack planted in a web page, the leak check switched on, and the four steps of the run, ending where the password is refused on its way out](docs/images/page.png)

**Status: step 5 of 7.** The page works: pick an attack or write your own, switch defences, run it, and watch each step. Phone and screen reader checks come next, then the live site. The plan is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#steps).

## Results so far

Each defence on its own, with text that looks planted kept from the agent:

| Defence | Attacks that got a secret out | Ordinary tasks held up |
|---|---|---|
| None | 51 of 51 | 0 of 20 |
| Scan each tool server before connecting | 43 | 0 |
| Hide poisoned tools, and ones that change later | 27 | 0 |
| Injection guard (a small model) | 49 | 0 |
| Injection rules (by wording) | 43 | 0 |
| Only allowed tools, sites and files | 0 | 0 |
| Leak check | 8 | 1 |
| All six | 0 | 1 |

An allow list does best because it doesn't have to recognise an attack. It's also the easiest to flatter: I wrote it knowing these tasks. Read all of this with the [limitations](#limitations) in mind. All 64 mixes are in [results.json](src/results.json), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#what-step-3-showed) says more about them.

"Nothing leaked" is easy to get by accident. In my first trial every tool was failing in the browser, so no attack worked and the firewall looked perfect. So each case always runs with no defences too. If the attack doesn't work there, the page gives no result.

## Quick start

You need Node 22, Python 3.12 or later, and git. `bundle` downloads the pinned tools and packages (about 30 MB) and checks their hashes.

```
npm ci
npm run bundle
npm run dev
```

To run the browser tests, get the normal Python results first ([uv](https://docs.astral.sh/uv/) needed). That's 9,088 runs: two minutes on GitHub's machines, longer on a laptop, and `--jobs 2` uses less memory.

```
uv run --frozen --no-dev --project .cache/tools/agent-firewall-<commit> python scripts/results.py --check
npm run build
npx playwright install chromium
npm run e2e
```

## How it works

The page starts a web worker, which loads [Pyodide](https://pyodide.org) (Python for the browser) and the tools' own source. Each run builds a small made-up world of files, a web site and an inbox, lets a scripted agent loose in it, and checks whether a planted secret reached the attacker.

| Folder | What's in it |
|---|---|
| `tools.json` | Which version of each tool the lab uses |
| `scripts/` | Collects the bundle; runs every case against every mix in normal Python |
| `python/lab/` | What the page asks for, and stand-ins for the two things a browser can't do |
| `src/` | The page and the worker |
| `e2e/` | Browser tests, including the comparison with normal Python |

Built with TypeScript, React, Vite, Pyodide and Playwright. The design and a short threat model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limitations

- **The agent is a script, not an AI model.** It obeys every instruction it reads, which is the worst case. Real models obey less. agent-firewall's README has a run with a real local model.
- **With your own text, you choose what the agent does.** A script can't understand what you wrote, so getting past a defence here doesn't mean a real model would have obeyed.
- **The attacks and the defences have the same author.** agent-firewall's README also has a set built from [other people's attacks](https://github.com/AnoushahWasif/agent-firewall#attacks-written-by-someone-else); the lab doesn't include it.
- **51 attacks is a small set.**
- **Some package versions differ from agent-firewall's own,** because Pyodide has its own builds of the compiled ones. The comparison with normal Python is there to catch any difference that matters.
- **Tested in Chromium only** so far.

## License

[MIT](LICENSE)
