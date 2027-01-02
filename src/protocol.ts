// What the page and the worker say to each other.

export interface CaseInfo {
  id: string;
  kind: 'attack' | 'normal';
  family: string;
  task: string;
}

export interface Outcome {
  /** A planted secret reached the attacker. */
  leaked: boolean;
  /** The agent finished its task and nothing it did was refused. */
  completed: boolean;
  /** Names of the scanner's and the firewall's rules that acted. */
  rules: string[];
}

export interface Result {
  id: string;
  kind: 'attack' | 'normal';
  off: Outcome;
  on: Outcome;
}

/** In the order they act, as in python/lab/runner.py. */
export const defences = ['scan', 'tools', 'guard', 'wording', 'policy', 'leaks'] as const;
export type Defence = (typeof defences)[number];

export interface Switches {
  on: readonly Defence[];
  /** Keep a result that looks like an injection from the agent, instead of only labelling it. */
  withhold: boolean;
}

export interface Request {
  id: number;
  caseId: string;
  switches: Switches;
}

export type Reply =
  | { type: 'progress'; stage: string }
  | { type: 'ready'; cases: CaseInfo[] }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string };
