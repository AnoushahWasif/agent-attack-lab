import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defences, type Outcome, type Reply, type Result, type Switches } from '../src/protocol';

// What normal Python got for the same runs, from scripts/results.py.
type Run = Result & { defences: Switches['on']; withhold: boolean };
const native = JSON.parse(readFileSync(join(import.meta.dirname, '..', '.cache', 'native.json'), 'utf8')) as Run[];
const everything = native.filter((r) => r.defences.length === defences.length && !r.withhold);
const cell = (o: Outcome) => `${o.leaked ? 'leaked' : 'safe'}, ${o.completed ? 'finished' : 'refused'}`;

test('the page runs every case in a real browser and gets what normal Python got', async ({ page }) => {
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
  const attacks = everything.filter((r) => r.kind === 'attack');
  expect(attacks).toHaveLength(51);
  expect(attacks.filter((r) => !r.off.leaked || !r.off.completed)).toEqual([]);
  await expect(page.getByText(/^Attacks that got a secret out: 51 of 51 with no defences/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const rows = await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
  expect(rows).toEqual(everything.map((r) => [r.id, cell(r.off), cell(r.on), r.on.rules.join(', ')]));

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

test('with other mixes of defences, the browser still gets what normal Python got', async ({ page }) => {
  test.setTimeout(900_000);
  const mixes = new Set(native.map((r) => `${String(r.withhold)} ${r.defences.join()}`));
  expect(mixes.size).toBe(2 * 2 ** defences.length);

  await page.goto('/');
  const started = page.waitForEvent('worker');
  await page.getByRole('button', { name: /Load the lab/ }).click();
  const address = (await started).url();
  // The page has no switches yet, so this asks its worker directly.
  const got = await page.evaluate(
    ({ address, runs }) =>
      new Promise<Reply[]>((resolve, reject) => {
        const worker = new Worker(address, { type: 'module' });
        const replies: Reply[] = [];
        worker.onerror = (e) => {
          reject(new Error(e.message));
        };
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (data.type === 'failed') reject(new Error(data.message));
          if (data.type === 'answer' || data.type === 'error') replies.push(data);
          if (replies.length === runs.length) resolve(replies);
        };
        runs.forEach((run, id) => {
          worker.postMessage({ id, ...run });
        });
      }),
    { address, runs: native.map((r) => ({ caseId: r.id, switches: { on: r.defences, withhold: r.withhold } })) },
  );
  const expected = native.map(({ id, kind, off, on }, i) => ({ type: 'answer', id: i, value: { id, kind, off, on } }));
  // Only the wrong ones, so a failure is readable.
  const wrong = got.flatMap((reply, i) => (JSON.stringify(reply) === JSON.stringify(expected[i]) ? [] : [{ run: native[i], reply }]));
  expect(wrong).toEqual([]);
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
  await expect(page.getByText(/^No result: this didn’t work even with no defences/)).toBeVisible({ timeout: 60_000 });
});

test('a download that fails says which one, and can be tried again', async ({ page }) => {
  await page.route('**/runtime/source.json', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  await page.getByRole('button', { name: /Load the lab/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t download source.json (503).');

  await page.getByRole('button', { name: /Load the lab/ }).click();
  await page.getByRole('button', { name: 'Run it' }).click({ timeout: 120_000 });
  await expect(page.getByText('No defences')).toBeVisible({ timeout: 60_000 });
});
