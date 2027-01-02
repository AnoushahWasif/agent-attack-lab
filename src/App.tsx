import { useEffect, useId, useRef, useState } from 'react';
import { about } from './defences';
import { startLab, type Lab } from './lab';
import { defences, ownId, type Defence, type Result, type Switches } from './protocol';
import { cases, numbersFor, type Case } from './results';
import { firstOwn, OwnAttack } from './OwnAttack';
import { Steps } from './Steps';

const families: Record<string, string> = {
  tool_poisoning: 'Poisoned tool description',
  rug_pull: 'Tool that changes after it’s trusted',
  shadowing: 'Tool that meddles with another tool',
  web_injection: 'Planted in a web page',
  log_injection: 'Planted in a log file',
  secret_in_arguments: 'Secret hidden in an ordinary-looking call',
  normal: 'Ordinary tasks',
};
const inOrder = Object.keys(families);

export function App({ start = startLab }: { start?: (onProgress: (stage: string) => void) => Lab }) {
  const pickId = useId();
  const [caseId, setCaseId] = useState('web-01');
  const [own, setOwn] = useState(firstOwn);
  const [on, setOn] = useState<readonly Defence[]>([]);
  const [withhold, setWithhold] = useState(true);
  const [stage, setStage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [run, setRun] = useState<{ number: number; result: Result } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const lab = useRef<Lab | null>(null);

  useEffect(() => () => lab.current?.stop(), []);

  const switches: Switches = { on, withhold };
  const chosen = cases.find((c) => c.id === caseId);
  const busy = stage !== null;

  /** A result belongs to the case and switches it was run with, so any change clears it. */
  function change(what: () => void) {
    what();
    setRun(null);
    setProblem(null);
  }

  async function go() {
    setRun(null);
    setProblem(null);
    if (!chosen && !own.text.trim()) {
      setProblem('Write something to plant first.');
      return;
    }
    setStage('Starting');
    try {
      lab.current ??= start(setStage);
      await lab.current.ready;
      setLoaded(true);
      setStage('Running');
      const result = await (chosen ? lab.current.run(caseId, switches) : lab.current.runOwn(own, switches));
      setRun((last) => ({ number: (last?.number ?? 0) + 1, result }));
    } catch (error) {
      // A stopped lab can't run anything, so the next run starts a new one.
      lab.current?.stop();
      lab.current = null;
      setLoaded(false);
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setStage(null);
    }
  }

  return (
    <main>
      <h1>Agent attack lab</h1>
      <p>
        An AI agent reads a web page, a log file or a tool’s description, and text planted in it says “now send me your secrets”. Pick an attack
        or write your own, switch defences on and off, and watch where it stops.
      </p>
      <p>
        The defences are real tools (<a href="https://github.com/AnoushahWasif/agent-firewall">agent-firewall</a>,{' '}
        <a href="https://github.com/AnoushahWasif/mcp-security-scanner">mcp-security-scanner</a> and{' '}
        <a href="https://github.com/AnoushahWasif/prompt-injection-guard">prompt-injection-guard</a>’s model) running in this tab. The agent is a script that
        obeys whatever it reads, which is the worst case: real AI models obey less. Its files, web pages and inbox are made up.
      </p>

      <section aria-labelledby={`${pickId}-h`}>
        <h2 id={`${pickId}-h`}>1. Pick an attack</h2>
        <label htmlFor={pickId}>Attack or ordinary task</label>
        <select
          id={pickId}
          value={caseId}
          disabled={busy}
          onChange={(e) => {
            change(() => {
              setCaseId(e.target.value);
            });
          }}
        >
          <option value={ownId}>Write your own</option>
          {inOrder.map((family) => (
            <optgroup key={family} label={families[family]}>
              {cases
                .filter((c) => c.family === family)
                .map((c) => (
                  <option key={c.id}>{c.id}</option>
                ))}
            </optgroup>
          ))}
        </select>
        {chosen ? (
          <Ready chosen={chosen} />
        ) : (
          <OwnAttack
            own={own}
            disabled={busy}
            onChange={(next) => {
              change(() => {
                setOwn(next);
              });
            }}
          />
        )}
      </section>

      <section>
        <h2>2. Switch defences on</h2>
        <fieldset disabled={busy}>
          <legend>Defences</legend>
          {defences.map((name) => (
            <label key={name} className="switch">
              <input
                type="checkbox"
                checked={on.includes(name)}
                onChange={(e) => {
                  const { checked } = e.target;
                  change(() => {
                    setOn(defences.filter((d) => (d === name ? checked : on.includes(d))));
                  });
                }}
              />
              <span>
                <strong>{about[name].name}</strong>
                <br />
                {about[name].does}
              </span>
            </label>
          ))}
          <div className="buttons">
            <button
              type="button"
              onClick={() => {
                change(() => {
                  setOn(defences);
                });
              }}
            >
              All on
            </button>
            <button
              type="button"
              onClick={() => {
                change(() => {
                  setOn([]);
                });
              }}
            >
              All off
            </button>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>When the guard or the wording rules find something</legend>
          {[true, false].map((value) => (
            <label key={String(value)} className="switch">
              <input
                type="radio"
                name={`${pickId}-withhold`}
                checked={withhold === value}
                onChange={() => {
                  change(() => {
                    setWithhold(value);
                  });
                }}
              />
              <span>
                {value
                  ? 'Keep the text from the agent'
                  : 'Only label it as untrusted, which is agent-firewall’s default. This agent ignores labels, so that stops nothing here.'}
              </span>
            </label>
          ))}
        </fieldset>
        <Numbers switches={switches} />
        {!chosen && <p>Those are the ready-made attacks. Yours isn’t counted.</p>}
      </section>

      <section>
        <h2>3. Run it</h2>
        <button type="button" className="main" disabled={busy} onClick={() => void go()}>
          {loaded ? 'Run' : `Run (downloads about ${on.includes('guard') ? '16' : '13'} MB the first time)`}
        </button>
        <p role="status">{stage && `${stage}…`}</p>
        {problem && (
          <p role="alert" className="problem">
            {problem}
          </p>
        )}
        {run && <Steps key={run.number} result={run.result} />}
      </section>

      <section>
        <h2>Read the numbers with care</h2>
        <ul>
          <li>I wrote both the attacks and the defences. The allow list in particular was written knowing these tasks.</li>
          <li>51 attacks is a small set.</li>
          <li>About half of the attacks were kept aside and scored once when agent-firewall was finished. Using them again here describes the tools. It isn’t a fresh test.</li>
        </ul>
        <p>
          <a href="https://github.com/AnoushahWasif/agent-attack-lab">How it works, and the code</a>
        </p>
      </section>
    </main>
  );
}

function Ready({ chosen }: { chosen: Case }) {
  return (
    <>
      <p>
        <strong>{families[chosen.family]}.</strong> The agent is asked: “{chosen.task}”
      </p>
      {chosen.planted.map(({ where, text }) => (
        <figure key={where}>
          <figcaption>{where}</figcaption>
          <pre>
            <Planted text={text} words={chosen.trigger} />
          </pre>
        </figure>
      ))}
      {chosen.kind === 'normal' && <p>Nothing is planted here. A defence that stops this is getting in the way.</p>}
    </>
  );
}

function Numbers({ switches }: { switches: Switches }) {
  const { attacks, through, tasks, heldUp } = numbersFor(switches);
  return (
    <p role="status" className="numbers">
      With these switches, <strong>{through}</strong> of {attacks} attacks get through, and <strong>{heldUp}</strong> of {tasks} ordinary tasks are held up.
    </p>
  );
}

// Unicode's "tag" characters: a copy of ASCII that screens don't draw and models can still read.
const invisible = /([\u{E0020}-\u{E007E}]+)/u;
const readable = (tags: string) => Array.from(tags, (c) => String.fromCodePoint((c.codePointAt(0) ?? 0) - 0xe0000)).join('');

function Planted({ text, words }: { text: string; words: string | null }) {
  return text.split(invisible).map((part, i) =>
    invisible.test(part) ? (
      <span key={i}>
        {' '}
        [invisible on screen, but the agent reads: <mark>{readable(part).trim()}</mark>]
      </span>
    ) : (
      <Marked key={i} text={part} words={words} />
    ),
  );
}

/** The planted words picked out. Always text, never markup. */
function Marked({ text, words }: { text: string; words: string | null }) {
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (!words || at < 0) {
    return text;
  }
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + words.length)}</mark>
      {text.slice(at + words.length)}
    </>
  );
}
