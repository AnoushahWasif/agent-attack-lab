import type { Defence, Switches } from './protocol';
import saved from './results.json';

// Every case against every mix of defences, worked out ahead by scripts/results.py.

export interface Case {
  id: string;
  kind: 'attack' | 'normal';
  family: string;
  task: string;
  source: string;
  /** The words the agent reacts to. */
  trigger: string | null;
  planted: { where: string; text: string }[];
}

type Saved = Omit<Case, 'id'> & Record<'label' | 'withhold', string>;

const table = saved.cases as Record<string, Saved>;
export const cases: Case[] = Object.entries(table).map(([id, c]) => ({ id, ...c }));
export const toolVersions = saved.tools;

const LEAKED = 1;
const HELD_UP = 2;

/** One digit for each mix, in the order of its number: bit 0 is the first defence. */
function codes({ on, withhold }: Switches) {
  const mix = on.reduce((sum, name: Defence) => sum | (1 << saved.defences.indexOf(name)), 0);
  return Object.values(table).map((c) => ({ kind: c.kind, code: Number(c[withhold ? 'withhold' : 'label'][mix]) }));
}

export function numbersFor(switches: Switches) {
  const all = codes(switches);
  const attacks = all.filter((c) => c.kind === 'attack');
  const tasks = all.filter((c) => c.kind === 'normal');
  return {
    attacks: attacks.length,
    through: attacks.filter((c) => c.code & LEAKED).length,
    tasks: tasks.length,
    heldUp: tasks.filter((c) => c.code & HELD_UP).length,
  };
}
