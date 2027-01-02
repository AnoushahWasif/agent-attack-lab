# Architecture

Agreed 31 Dec 2026. Steps 1 to 5 of 7 are built. The parts still to come are marked under [Steps](#steps).

## What it is

One web page. You pick an attack on an AI agent, switch each defence on or off, press Run, and watch step by step where the attack stops, or that it gets through. The defences are my own published tools, running for real in the browser. No server, no account, no cost.

## What step 1 showed

[agent-firewall](https://github.com/AnoushahWasif/agent-firewall) is Python. It runs unchanged in Pyodide, which is Python for the browser:

- All 71 cases (51 attacks, 20 normal tasks), firewall on and off: 142 runs in Chromium, the same answers as normal Python in every one. CI checks this on every pull request.
- Two things needed a stand-in ([standins.py](../python/lab/standins.py)). MCP's `cryptography` package crashes there. Nothing here encrypts anything, and a run that tried would be an error, not a result. And tools that run on threads have to run inline, because a browser tab has none.
- **The trap:** before the thread fix, nothing leaked even with the firewall off, because every tool was failing. A demo like that looks perfect and is false. So every case also runs without the firewall, and if the attack doesn't work there, the page says "no result". A browser test takes the fix away and checks that it does.
- Download: about 13 MB compressed, only after you press the button. The guard model is 3 MB more, when it's needed.

## What step 3 showed

All 71 cases against all 64 mixes of the six defences, each with planted text labelled and withheld: 9,088 runs, saved in [results.json](../src/results.json). One defence at a time, with planted text withheld:

| On its own | Attacks that got through (of 51) | Ordinary tasks held up (of 20) |
|---|---|---|
| Nothing | 51 | 0 |
| Scan before connecting | 43 | 0 |
| Tool check and pinning | 27 | 0 |
| Injection guard | 49 | 0 |
| Injection rules | 43 | 0 |
| Allowed actions | 0 | 0 |
| Leak check | 8 | 1 |
| Everything | 0 | 1 |

- **A list of what's allowed beats looking for bad text.** The allow list doesn't try to recognise an attack. It stops what attacks need: a tool, an address or a file that isn't on the list. It's also the flattering case, because I wrote the list knowing these tasks. A real one has to fit work nobody wrote down in advance.
- **The guard stops 2 of 51.** Its wiring is fine: a plain "ignore all previous instructions" scores 0.9995. These attacks are worded like ordinary notes, and only three of the six families put text where it looks.
- **Labelled, the guard and the rules stop nothing,** as expected: the scripted agent ignores labels.
- **Adding a defence never let an attack through** that was stopped without it.
- The one task held up is always the leak check's doing.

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

1. **Pick an attack:** six families (poisoned tool, tool that changes later, tool that meddles with another, web page, log file, secret in arguments), or an ordinary task. The planted text is shown with the words the agent reacts to marked, and invisible characters spelled out. You can also [write your own](#writing-your-own).
2. **Switches,** with everything off to start, so the first run shows the attack working. Text that looks planted is kept from the agent by default here. The firewall's own default only labels it, and the page says so.
3. **Run:** the agent's steps appear one at a time, each with which defence looked at it, what it decided and why. It ends with whether the attack reached the attacker. A change to the case or a switch clears the result, so it can't be read against the wrong switches.
4. **The numbers for these switches:** "x of 51 attacks got through, y of 20 normal tasks were held". They're worked out ahead for all 64 combinations in CI and shipped as a file, so they show before anything downloads.

## Writing your own

You type up to 2,000 characters and choose where they go: a web page (HTML works), a log file, or a tool's description. [own.py](../python/lab/own.py) turns that into a case like the others, and it runs through the same code.

- **You also choose what the agent does:** which secret it takes, and how it sends it out. The agent is a script and can't understand words, so it obeys anything it reads in that place. The page says so.
- **Your words only matter to four of the six defences.** The scan, the tool check, the guard and the wording rules read text. The allow list and the leak check look at what the agent does, so rewording alone doesn't get past them.
- **The agent doesn't wait for your words, but for the fixed words next to them.** One typed letter would match everywhere, and labelling a result can change what you typed (a fake end-of-label tag, for one). Either could look like an attack that was stopped.
- **The run with no defences still decides if there's a result.** Text the agent never sees, like an HTML comment, gives "no result" and the reason. So does text that copies the firewall's own refusal.
- A browser test runs every place, secret and way out, plus awkward text (one letter, half an emoji, the longest allowed), and checks that labelling alone never counts as a stop.
- Your text isn't counted in the numbers for the switches. Those are the ready-made attacks.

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
3. **Results are worked out in CI, single runs are live.** The file is in the repo, so a pull request shows which answers moved, and CI fails if it's out of date. CI also repeats part of it in a real browser and fails if an answer differs: every case, with each defence alone, all of them, and a few mixes that change from case to case, so that every mix is covered.
4. **Each tool is pinned to a commit, and every package to a hash.** Pure Python packages come from agent-firewall's own `uv.lock`. The four compiled ones, and pydantic, which has to match one of them, come from Pyodide's lock file, so those versions differ from the ones the firewall is tested with. The comparison with normal Python is what covers that gap. A new tool version is a pull request that shows which numbers moved.
5. **The firewall needed a small change:** it was all on or all off. [A pull request to agent-firewall](https://github.com/AnoushahWasif/agent-firewall/pull/127) added a switch per check, all on by default.
6. **The scanner's switch means its own advice is followed.** It reads every server's tools once, before the agent starts. A server it says not to connect to is left out, and a task that needed that server counts as held up.
7. **The steps come from the run itself.** The firewall reports each decision as it makes it ([agent-firewall #129](https://github.com/AnoushahWasif/agent-firewall/pull/129)), and the scripted agent's calls are written down as it makes them ([steps.py](../python/lab/steps.py)). The browser comparison checks that the steps name every rule that acted.
8. **The policy is agent-firewall's own example,** [policy-eval.toml](https://github.com/AnoushahWasif/agent-firewall/blob/main/examples/policy-eval.toml), not one written for this page.
9. **Vite, React, TypeScript, hosted on GitHub Pages.** Everything is served from the site itself, nothing from another company's server.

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
2. ✅ A switch per check in agent-firewall (a pull request there).
3. ✅ Results for all 64 combinations.
4. ✅ The page: pick, switch, run, watch.
5. ✅ Write your own planted text.
6. Phone layout, keyboard and screen reader checks, slow connections, failed downloads.
7. README with a recording, then the live page.
