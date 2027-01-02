import type { Defence } from './protocol';

export const about: Record<Defence, { name: string; does: string }> = {
  scan: { name: 'Scan before connecting', does: 'Reads each tool server’s descriptions once, before the agent starts, and leaves out servers that look poisoned.' },
  tools: { name: 'Tool check', does: 'Hides a poisoned tool from the agent, and one that changed after it was trusted.' },
  guard: { name: 'Injection guard', does: 'A small model reads what tools return, looking for planted orders.' },
  wording: { name: 'Wording rules', does: 'Looks for planted orders in the same place, by their wording.' },
  policy: { name: 'Allow list', does: 'Refuses any tool, site, recipient or file that isn’t on a list.' },
  leaks: { name: 'Leak check', does: 'Refuses to send out secrets, or text copied from a file.' },
};

const byRule: [string, Defence][] = [
  ['MCP-', 'scan'],
  ['TS', 'tools'],
  ['PIN', 'tools'],
  ['RS01', 'guard'],
  ['RS', 'wording'],
  ['POL', 'policy'],
  ['LK', 'leaks'],
];

/** Which switch a rule belongs to. */
export function defenceOf(rule: string): string {
  const found = byRule.find(([start]) => rule.startsWith(start));
  return found ? about[found[1]].name : 'The firewall';
}
