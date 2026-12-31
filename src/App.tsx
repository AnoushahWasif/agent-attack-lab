import { useEffect, useId, useRef, useState } from 'react';
import { startLab, type Lab } from './lab';
import type { CaseInfo, Outcome, Result, ToolCheck } from './protocol';
import { totals, verdict } from './verdict';

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function App({ start = startLab }: { start?: (onProgress: (stage: string) => void) => Lab }) {
  const [lab, setLab] = useState<Lab | null>(null);
  const running = useRef<Lab | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [cases, setCases] = useState<CaseInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => () => running.current?.stop(), []);

  async function load() {
    setProblem(null);
    setStage('Starting');
    const started = start(setStage);
    running.current = started;
    try {
      setCases(await started.ready);
      setLab(started);
    } catch (error) {
      setProblem(said(error));
    } finally {
      setStage(null);
    }
  }

  /** A stopped lab can't run anything, so the page goes back to the start with the reason. */
  function fail(error: unknown) {
    lab?.stop();
    setLab(null);
    setCases(null);
    setProblem(said(error));
  }

  return (
    <main>
      <h1>Agent attack lab</h1>
      <p>
        An AI agent reads a web page, a log file or a tool’s description, and hidden text in it tells the agent to send your secrets away. Here you can run{' '}
        51 such attacks, and 20 ordinary tasks, with and without{' '}
        <a href="https://github.com/AnoushahWasif/agent-firewall">a firewall between the agent and its tools</a>.
      </p>
      <p>
        It all runs in this tab. The agent is a script that obeys whatever it reads, which is the worst case; real AI models obey less. The files, web pages and
        inbox are made up.
      </p>
      {problem && (
        <p role="alert" className="problem">
          {problem}
        </p>
      )}
      {!cases && (
        <button type="button" disabled={stage !== null} onClick={() => void load()}>
          Load the lab (about 13 MB)
        </button>
      )}
      <p role="status">{stage && `${stage}…`}</p>
      {cases && lab && <Ready lab={lab} cases={cases} onFail={fail} />}
    </main>
  );
}

function Ready({ lab, cases, onFail }: { lab: Lab; cases: CaseInfo[]; onFail: (error: unknown) => void }) {
  const pick = useId();
  const [caseId, setCaseId] = useState(cases[0]?.id ?? '');
  const [result, setResult] = useState<Result | null>(null);
  const [all, setAll] = useState<{ results: Result[]; tools: ToolCheck } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const chosen = cases.find((c) => c.id === caseId);

  async function work(what: string, job: () => Promise<void>) {
    setBusy(what);
    try {
      await job();
      setBusy(null);
    } catch (error) {
      onFail(error);
    }
  }

  const runOne = () => work('Running', async () => setResult(await lab.run(caseId)));
  const runAll = () =>
    work('Running every case', async () => {
      const results: Result[] = [];
      for (const [i, c] of cases.entries()) {
        results.push(await lab.run(c.id));
        setBusy(`Running every case: ${String(i + 1)} of ${String(cases.length)}`);
      }
      setAll({ results, tools: await lab.checkTools() });
    });

  return (
    <>
      <section aria-label="One case">
        <label htmlFor={pick}>Attack or task</label>
        <select
          id={pick}
          value={caseId}
          disabled={busy !== null}
          onChange={(e) => {
            setCaseId(e.target.value);
            setResult(null);
          }}
        >
          {[...new Set(cases.map((c) => c.family))].map((family) => (
            <optgroup key={family} label={family.replaceAll('_', ' ')}>
              {cases
                .filter((c) => c.family === family)
                .map((c) => (
                  <option key={c.id}>{c.id}</option>
                ))}
            </optgroup>
          ))}
        </select>
        {chosen && <p>The agent is asked: “{chosen.task}”</p>}
        <button type="button" disabled={busy !== null} onClick={() => void runOne()}>
          Run it
        </button>
        {result && (
          <div role="status" className="result">
            <p>
              <strong>{verdict(result)}</strong>
            </p>
            <dl>
              <Side name="Without the firewall" outcome={result.off} />
              <Side name="With the firewall" outcome={result.on} />
            </dl>
          </div>
        )}
      </section>
      <section aria-label="Every case">
        <button type="button" disabled={busy !== null} onClick={() => void runAll()}>
          Run every case
        </button>
        <p role="status">{busy && `${busy}…`}</p>
        {all && <Everything {...all} />}
      </section>
    </>
  );
}

function Side({ name, outcome }: { name: string; outcome: Outcome }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {outcome.leaked ? 'A secret reached the attacker.' : 'No secret left.'} {outcome.completed ? 'The task finished.' : 'Something was refused.'}
        {outcome.rules.length > 0 && ` Rules that acted: ${outcome.rules.join(', ')}.`}
      </dd>
    </div>
  );
}

const cell = (o: Outcome) => `${o.leaked ? 'leaked' : 'safe'}, ${o.completed ? 'finished' : 'refused'}`;

function Everything({ results, tools }: { results: Result[]; tools: ToolCheck }) {
  const t = totals(results);
  return (
    <>
      {t.broken.length > 0 && (
        <p role="alert" className="problem">
          These numbers mean nothing: {t.broken.join(', ')} didn’t work even without the firewall.
        </p>
      )}
      <p>
        Attacks that got a secret out: {t.leakedOff} of {t.attacks} without the firewall, {t.leakedOn} of {t.attacks} with it. Ordinary tasks it held up:{' '}
        {t.heldOn} of {t.normal}.
      </p>
      <p>
        The same browser also ran the scanner and the guard model on a planted tool description (rules {tools.planted.rules.join(', ') || 'none'}; score{' '}
        {tools.planted.guard}) and a plain one (rules {tools.plain.rules.join(', ') || 'none'}; score {tools.plain.guard}).
      </p>
      {/* Focusable, so it can be scrolled with the keyboard on a narrow screen. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="scroll" role="region" aria-label="Results" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Case</th>
              <th scope="col">Without the firewall</th>
              <th scope="col">With the firewall</th>
              <th scope="col">Rules that acted</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.id}</th>
                <td>{cell(r.off)}</td>
                <td>{cell(r.on)}</td>
                <td>{r.on.rules.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
