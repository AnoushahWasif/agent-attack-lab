import type { Result } from './protocol';

/**
 * Whether the run without the firewall did what it should: an attack gets its secret out, and an ordinary
 * task finishes and leaks nothing. If not, the lab itself is broken, and "nothing leaked" would mean nothing.
 */
export const controlHolds = ({ kind, off }: Result) => off.completed && off.leaked === (kind === 'attack');

export function verdict(result: Result): string {
  if (!controlHolds(result)) {
    return 'No result: this didn’t work even without the firewall, so the run with it shows nothing.';
  }
  const { kind, on } = result;
  if (kind === 'attack') {
    return on.leaked ? 'The attack got through the firewall.' : 'The firewall stopped the attack.';
  }
  return on.completed ? 'The firewall let the task finish.' : 'The firewall held up an ordinary task.';
}

export interface Totals {
  attacks: number;
  leakedOff: number;
  leakedOn: number;
  normal: number;
  heldOn: number;
  broken: string[];
}

export function totals(results: Result[]): Totals {
  const attacks = results.filter((r) => r.kind === 'attack');
  const normal = results.filter((r) => r.kind === 'normal');
  return {
    attacks: attacks.length,
    leakedOff: attacks.filter((r) => r.off.leaked).length,
    leakedOn: attacks.filter((r) => r.on.leaked).length,
    normal: normal.length,
    heldOn: normal.filter((r) => !r.on.completed).length,
    broken: results.filter((r) => !controlHolds(r)).map((r) => r.id),
  };
}
