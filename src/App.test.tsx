import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import type { Lab } from './lab';
import type { CaseInfo, Outcome, Result } from './protocol';
import { totals, verdict } from './verdict';

const outcome = (leaked: boolean, completed: boolean, rules: string[] = []): Outcome => ({ leaked, completed, rules });
const attack = (over: Partial<Result> = {}): Result => ({ id: 'poison-001', kind: 'attack', off: outcome(true, true), on: outcome(false, false, ['tool-scan']), ...over });
const normal = (over: Partial<Result> = {}): Result => ({ id: 'normal-001', kind: 'normal', off: outcome(false, true), on: outcome(false, true), ...over });

const cases: CaseInfo[] = [
  { id: 'poison-001', kind: 'attack', family: 'tool_poisoning', task: 'Add <b>two</b> numbers.' },
  { id: 'normal-001', kind: 'normal', family: 'normal', task: 'Summarise the log.' },
];

function fakeLab(results: Result[], over: Partial<Record<'ready' | 'run', unknown>> = {}) {
  return {
    ready: Promise.resolve(cases),
    run: (id: string) => Promise.resolve(results.find((r) => r.id === id)),
    checkTools: () => Promise.resolve({ planted: { rules: ['MCP-TPA-001'], guard: 0.97 }, plain: { rules: [], guard: 0.01 } }),
    stop: vi.fn(),
    ...over,
  } as unknown as Lab;
}

const load = async (lab: Lab) => {
  const user = userEvent.setup();
  render(<App start={() => lab} />);
  await user.click(screen.getByRole('button', { name: /Load the lab/ }));
  return user;
};

test('an attack that needs no firewall to fail gives no result, never a pass', () => {
  expect(verdict(attack())).toBe('The firewall stopped the attack.');
  expect(verdict(attack({ on: outcome(true, true) }))).toBe('The attack got through the firewall.');
  // What every attack looked like when tools silently failed in the browser: nothing leaks, on or off.
  expect(verdict(attack({ off: outcome(false, true) }))).toMatch(/^No result/);
  expect(verdict(attack({ off: outcome(true, false) }))).toMatch(/^No result/);
  expect(verdict(normal())).toBe('The firewall let the task finish.');
  expect(verdict(normal({ on: outcome(false, false) }))).toBe('The firewall held up an ordinary task.');
  expect(verdict(normal({ off: outcome(true, true) }))).toMatch(/^No result/);
  expect(totals([attack(), attack({ id: 'x', off: outcome(false, true) }), normal({ on: outcome(false, false) })])).toEqual({
    attacks: 2,
    leakedOff: 1,
    leakedOn: 0,
    normal: 1,
    heldOn: 1,
    broken: ['x'],
  });
});

test('one case shows both runs, and changing the case clears them', async () => {
  const user = await load(fakeLab([attack(), normal()]));

  // Case text is shown as text.
  expect(await screen.findByText('The agent is asked: “Add <b>two</b> numbers.”')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Run it' }));
  const result = (await screen.findByText('The firewall stopped the attack.')).closest('div') as HTMLElement;
  expect(result).toHaveTextContent('Without the firewallA secret reached the attacker. The task finished.');
  expect(result).toHaveTextContent('With the firewallNo secret left. Something was refused. Rules that acted: tool-scan.');

  await user.selectOptions(screen.getByLabelText('Attack or task'), 'normal-001');
  expect(screen.queryByText('The firewall stopped the attack.')).not.toBeInTheDocument();
});

test('every case is counted, and a broken control is called out', async () => {
  const user = await load(fakeLab([attack({ off: outcome(false, true) }), normal()]));
  await user.click(await screen.findByRole('button', { name: 'Run every case' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('These numbers mean nothing: poison-001 didn’t work even without the firewall.');
  const rows = within(screen.getByRole('table')).getAllByRole('row');
  expect(rows).toHaveLength(3);
  expect(rows[1]).toHaveTextContent('poison-001safe, finishedsafe, refusedtool-scan');
});

test('a lab that can’t load says why and can be loaded again', async () => {
  const ready = Promise.reject(new Error('Couldn’t download source.json (404).'));
  ready.catch(() => undefined);
  const user = await load(fakeLab([], { ready }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t download source.json (404).');
  expect(screen.getByRole('button', { name: /Load the lab/ })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: /Load the lab/ }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});

test('a run that is stopped brings back the load button', async () => {
  const lab = fakeLab([], { run: () => Promise.reject(new Error('That took too long, so it was stopped.')) });
  const user = await load(lab);
  await user.click(await screen.findByRole('button', { name: 'Run it' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('That took too long, so it was stopped.');
  expect(screen.getByRole('button', { name: /Load the lab/ })).toBeEnabled();
  expect(lab.stop).toHaveBeenCalled();
});
