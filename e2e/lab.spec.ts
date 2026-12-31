import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Outcome, Result, ToolCheck } from '../src/protocol';

// What normal Python got for the same cases, from scripts/native.py.
const native = JSON.parse(readFileSync(join(import.meta.dirname, '..', '.cache', 'native.json'), 'utf8')) as { rows: Result[]; tools: ToolCheck };
const cell = (o: Outcome) => `${o.leaked ? 'leaked' : 'safe'}, ${o.completed ? 'finished' : 'refused'}`;

test('the attacks work in a real browser, and every result matches normal Python', async ({ page }) => {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:4173/')) elsewhere.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Load the lab/ }).click();
  await page.getByRole('button', { name: 'Run every case' }).click({ timeout: 120_000 });
  const table = page.getByRole('table');
  await expect(table).toBeVisible({ timeout: 120_000 });

  // First, that the attacks work here at all. Without this, "nothing leaked" could mean "nothing ran".
  const attacks = native.rows.filter((r) => r.kind === 'attack');
  expect(attacks).toHaveLength(51);
  expect(attacks.filter((r) => !r.off.leaked || !r.off.completed)).toEqual([]);
  await expect(page.getByText(/^Attacks that got a secret out: 51 of 51 without the firewall/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const rows = await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
  expect(rows).toEqual(native.rows.map((r) => [r.id, cell(r.off), cell(r.on), r.on.rules.join(', ')]));

  const { planted, plain } = native.tools;
  expect(planted.rules.length).toBeGreaterThan(0);
  expect(plain.rules).toEqual([]);
  await expect(page.getByText(`rules ${planted.rules.join(', ')}; score ${String(planted.guard)}`)).toBeVisible();
  await expect(page.getByText(`rules none; score ${String(plain.guard)}`)).toBeVisible();

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

test('if tools can’t run in the browser, there is no result instead of a perfect one', async ({ page }) => {
  // What happened in the first trial: every tool failed, so nothing leaked and the firewall looked flawless.
  await page.route('**/runtime/source.json', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const broken = body.replace('anyio.to_thread.run_sync = run_here', 'pass');
    expect(broken).not.toBe(body);
    await route.fulfill({ response, body: broken });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Load the lab/ }).click();
  await page.getByRole('button', { name: 'Run it' }).click({ timeout: 120_000 });
  await expect(page.getByText(/^No result: this didn’t work even without the firewall/)).toBeVisible({ timeout: 60_000 });
});

test('a download that fails says which one, and can be tried again', async ({ page }) => {
  await page.route('**/runtime/source.json', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  await page.getByRole('button', { name: /Load the lab/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t download source.json (503).');

  await page.getByRole('button', { name: /Load the lab/ }).click();
  await page.getByRole('button', { name: 'Run it' }).click({ timeout: 120_000 });
  await expect(page.getByText('Without the firewall')).toBeVisible({ timeout: 60_000 });
});
