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
  /** Names of the firewall's rules that acted. */
  rules: string[];
}

export interface Result {
  id: string;
  kind: 'attack' | 'normal';
  off: Outcome;
  on: Outcome;
}

export type ToolCheck = Record<'planted' | 'plain', { rules: string[]; guard: number }>;

export type Request = { id: number } & ({ type: 'run'; caseId: string } | { type: 'tools' });

export type Reply =
  | { type: 'progress'; stage: string }
  | { type: 'ready'; cases: CaseInfo[] }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string };
