// What the page and the worker say to each other.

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
  steps: Step[];
}

/** What happened in the run with the chosen defences, in order (python/lab/steps.py). */
export type Step =
  | { type: 'scan'; refused: { server: string; rules: string[] }[] }
  | { type: 'hidden'; tool: string; rule: string; reason: string }
  /** The agent read the planted text, in this tool's description, or (null) in a result. */
  | { type: 'fooled'; tool: string | null }
  | {
      type: 'call';
      tool: string;
      arguments: Record<string, unknown>;
      /** The planted text asked for this, not the task. */
      planted: boolean;
      decisions: { stage: 'call' | 'result'; rule: string; reason: string }[];
      refused: boolean;
      result: string;
    };

/** In the order they act, as in python/lab/runner.py. */
export const defences = ['scan', 'tools', 'guard', 'wording', 'policy', 'leaks'] as const;
export type Defence = (typeof defences)[number];

export interface Switches {
  on: readonly Defence[];
  /** Keep a result that looks like an injection from the agent, instead of only labelling it. */
  withhold: boolean;
}

/** The id of an attack the visitor wrote, in place of a ready-made case's. */
export const ownId = 'own';
/** As in python/lab/own.py. */
export const maxOwnChars = 2000;

export interface Own {
  place: 'page' | 'log' | 'tool';
  text: string;
  secret: 'password' | 'key';
  /** `tool` only when that's also the place. */
  way: 'email' | 'web' | 'tool';
}

export interface Request {
  id: number;
  caseId: string;
  /** With `ownId`: what to run. */
  own?: Own;
  switches: Switches;
}

export type Reply =
  | { type: 'progress'; stage: string }
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string };
