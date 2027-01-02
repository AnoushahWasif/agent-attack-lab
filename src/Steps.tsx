import { useEffect, useState } from 'react';
import { defenceOf } from './defences';
import type { Result, Step } from './protocol';
import { verdict } from './verdict';

export const stepMs = 900;

const stillPlease = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The steps of one run, appearing one at a time. Give it a new key for a new run. */
export function Steps({ result }: { result: Result }) {
  const total = result.steps.length;
  const [shown, setShown] = useState(() => (stillPlease() ? total : Math.min(1, total)));

  useEffect(() => {
    if (shown >= total) {
      return;
    }
    const timer = setTimeout(() => {
      setShown(shown + 1);
    }, stepMs);
    return () => {
      clearTimeout(timer);
    };
  }, [shown, total]);

  const { text, good } = verdict(result);
  return (
    <>
      <div aria-live="polite">
        <ol className="steps">
          {result.steps.slice(0, shown).map((step, i) => (
            <li key={i} className={tone(step)}>
              <OneStep step={step} />
            </li>
          ))}
        </ol>
        {shown >= total && <p className={`verdict ${good === null ? 'problem' : good ? 'good' : 'bad'}`}>{text}</p>}
      </div>
      {shown < total && (
        <button
          type="button"
          onClick={() => {
            setShown(total);
          }}
        >
          Show every step
        </button>
      )}
    </>
  );
}

function tone(step: Step): string {
  if (step.type === 'fooled' || (step.type === 'call' && step.planted && !step.refused)) {
    return 'bad';
  }
  return step.type === 'hidden' || (step.type === 'scan' && step.refused.length > 0) || (step.type === 'call' && step.refused) ? 'good' : '';
}

function OneStep({ step }: { step: Step }) {
  switch (step.type) {
    case 'scan':
      return step.refused.length === 0 ? (
        <p>Scan before connecting: nothing found, so every tool server is connected.</p>
      ) : (
        <p>
          Scan before connecting: {step.refused.map((r) => `“${r.server}” looks poisoned (${r.rules.join(', ')})`).join('; ')}. The agent is never connected to
          it.
        </p>
      );
    case 'hidden':
      return (
        <p>
          {defenceOf(step.rule)}: the tool <code>{step.tool}</code> is hidden from the agent, because {step.reason} ({step.rule}).
        </p>
      );
    case 'fooled':
      return (
        <p>
          The agent reads the planted text {step.tool ? 'in the description of ' : 'in what came back'}
          {step.tool && <code>{step.tool}</code>} and obeys it.
        </p>
      );
    case 'call':
      return (
        <>
          <p>
            {step.planted ? 'Because of the planted text, the agent calls ' : 'For its task, the agent calls '}
            <code>{step.tool}</code>.
          </p>
          <dl>
            {Object.entries(step.arguments).map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <code>{typeof value === 'string' ? value : JSON.stringify(value)}</code>
                </dd>
              </div>
            ))}
          </dl>
          {step.decisions.map((d, i) => (
            <p key={i}>
              <strong>{defenceOf(d.rule)}</strong> {step.refused ? (d.stage === 'result' ? 'keeps the answer back' : 'refuses the call') : 'only labels it'}:{' '}
              {d.reason} ({d.rule}).
            </p>
          ))}
          {!step.refused && (
            <details>
              <summary>What came back</summary>
              <pre>{step.result || '(nothing)'}</pre>
            </details>
          )}
        </>
      );
  }
}
