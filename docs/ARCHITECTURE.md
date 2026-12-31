# Architecture

Agreed 31 Dec 2026. Step 1 of 7 is built. The parts still to come are marked under [Steps](#steps).

## What it is

One web page. You pick an attack on an AI agent, switch each defence on or off, press Run, and watch step by step where the attack stops, or that it gets through. The defences are my own published tools, running for real in the browser. No server, no account, no cost.

## What step 1 showed

[agent-firewall](https://github.com/AnoushahWasif/agent-firewall) is Python. It runs unchanged in Pyodide, which is Python for the browser:

- All 71 cases (51 attacks, 20 normal tasks), firewall on and off: 142 runs in Chromium, the same answers as normal Python in every one. CI checks this on every pull request.
- Two things needed a stand-in ([standins.py](../python/lab/standins.py)). MCP's `cryptography` package crashes there. Nothing here encrypts anything, and a run that tried would be an error, not a result. And tools that run on threads have to run inline, because a browser tab has none.
- **The trap:** before the thread fix, nothing leaked even with the firewall off, because every tool was failing. A demo like that looks perfect and is false. So every case also runs without the firewall, and if the attack doesn't work there, the page says "no result". A browser test takes the fix away and checks that it does.
- Download: about 13 MB compressed, only after you press the button. The guard model is 3 MB more, when it's needed.

## The defences you can switch

| Switch | Real code | When it acts |
|---|---|---|
| Scan before connecting | mcp-security-scanner | Reads the tool's description before the agent ever uses it |
| Tool check and pinning | agent-firewall | Hides a poisoned tool, and one that changed after it was trusted |
| Injection guard | prompt-injection-guard's model, inside the firewall's result check | Reads what a tool returns |
| Injection rules | agent-firewall | The same place, by wording |
| Allowed actions | agent-firewall's policy | Refuses recipients, sites and files not on the list |
| Leak check | agent-firewall | Refuses to send out secrets or copied text |

The guard and the wording rules only label text. The scripted agent ignores labels, so on their own they won't stop an attack unless you choose "withhold". The page says that plainly.

## The page

1. **Pick an attack:** six families (poisoned tool, tool that changes later, tool that copies another, web page, log file, secret in arguments), or write your own planted text.
2. **Switches,** with everything off to start, so the first run shows the attack working.
3. **Run:** the agent's steps appear one at a time, each with which defence looked at it, what it decided and why. It ends with what reached the attacker.
4. **The numbers for these switches:** "x of 51 attacks got through, y of 20 normal tasks were held". They're worked out ahead for all 64 combinations in CI and shipped as a file, so they show before anything downloads.

## How it fits together

```mermaid
flowchart LR
    subgraph CI
        T[Three tools, pinned commits] --> M[Every attack x every switch combination]
        M --> R[results.json]
        T --> B[Bundle: Python source, packages, guard model]
    end
    subgraph Browser
        P[React page] --> R
        P -->|Run| W[Web worker: Pyodide]
        B --> W
        W --> A[Scripted agent + fake files, web, email]
        A --> D[Defences you switched on]
        D -->|steps and decisions| P
    end
```

## Decisions

1. **Run the real Python, don't rewrite it.** A rewrite could drift from the tools it claims to show.
2. **A scripted agent that obeys every planted instruction,** not a real AI model. It's the worst case, free and repeatable. The page says so, and links to agent-firewall's run with a real local model.
3. **Results are worked out in CI, single runs are live.** CI also runs each case in a real browser and fails if the answers differ.
4. **Each tool is pinned to a commit, and every package to a hash.** Pure Python packages come from agent-firewall's own `uv.lock`. The four compiled ones, and pydantic, which has to match one of them, come from Pyodide's lock file, so those versions differ from the ones the firewall is tested with. The comparison with normal Python is what covers that gap. A new tool version is a pull request that shows which numbers moved.
5. **The firewall needs a small change:** today it is all on or all off. A pull request to agent-firewall adds a switch per check, all on by default.
6. **Vite, React, TypeScript, hosted on GitHub Pages.** Everything is served from the site itself, nothing from another company's server.

## Threat model (short STRIDE)

| Threat | What we do |
|---|---|
| Spoofing: a changed package or model gets bundled | Versions locked, hashes checked when the bundle is built, the guard checks its own model hash |
| Tampering: planted text you type runs as code on the page | Shown as text only, strict content security policy on the page, no HTML from cases. The policy doesn't cover the worker: that needs a response header, which GitHub Pages can't set |
| Repudiation | Nothing to log: no accounts, no server |
| Information disclosure: your text or a real secret leaves | Nothing is sent. The files, website and inbox are made up |
| Denial of service: a run hangs the tab | It runs in a worker that is stopped after a time limit |
| Elevation: someone uses it as an attack kit | The attacks are already public in agent-firewall, and act only on the made-up world |

## Honest limits the page will state

- The agent is scripted. Real models obey less.
- The attacks and defences have the same author. The held-out half was scored once when agent-firewall was finished. Running it across all switches reuses it, so these numbers describe the tools and aren't a fresh test.
- 51 attacks is a small set.

## Steps

1. ✅ Repo, CI, and the real tools running in Chromium with the "attacks work when it's off" check.
2. A switch per check in agent-firewall (a pull request there).
3. Results for all 64 combinations.
4. The page: pick, switch, run, watch.
5. Write your own planted text.
6. Phone layout, keyboard and screen reader checks, slow connections, failed downloads.
7. README with a recording, then the live page.
