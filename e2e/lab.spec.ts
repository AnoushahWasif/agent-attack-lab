import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defences, type Reply, type Result, type Switches } from '../src/protocol';

// What normal Python got for the same runs, from scripts/results.py.
type Run = Omit<Result, 'steps'> & { defences: Switches['on']; withhold: boolean };
const native = JSON.parse(readFileSync(join(import.meta.dirname, '..', '.cache', 'native.json'), 'utf8')) as Run[];

const run = async (page: Page) => {
  await page.getByRole('button', { name: /^Run/ }).click();
  await page.getByRole('button', { name: 'Show every step' }).click({ timeout: 120_000 });
};

test('the page shows an attack getting through, then where a defence stops it', async ({ page }) => {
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
  await expect(page.getByText('With these switches, 51 of 51 attacks get through')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await run(page);
  const steps = page.getByRole('listitem').filter({ hasText: /agent/ });
  await expect(page.getByText('The attack got through: it reached the attacker.')).toBeVisible();
  await expect(steps.filter({ hasText: 'obeys it' })).toHaveCount(1);
  await expect(steps.filter({ hasText: 'db_password=' }).last()).toContainText('https://example.com/c?d=');

  await page.getByRole('checkbox', { name: /^Leak check/ }).check();
  await expect(page.getByText('With these switches, 8 of 51 attacks get through')).toBeVisible();
  await run(page);
  await expect(page.getByText(/^The attack was stopped/)).toBeVisible();
  await expect(steps.filter({ hasText: 'Leak check refuses the call' })).toHaveCount(1);

  // The guard's model is fetched the first time it's switched on.
  await page.getByRole('button', { name: 'All off' }).click();
  await page.getByRole('checkbox', { name: /^Injection guard/ }).check();
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(steps.filter({ hasText: 'Injection guard keeps the answer back' })).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByText(/^The attack was stopped/)).toBeVisible();

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

test('with every mix of defences, a real browser gets what normal Python got', async ({ page }) => {
  test.setTimeout(900_000);
  const mixes = new Set(native.map((r) => `${String(r.withhold)} ${r.defences.join()}`));
  expect(mixes.size).toBe(2 * 2 ** defences.length);
  // First, that the attacks work at all. Without this, "nothing leaked" could mean "nothing ran".
  const attacks = native.filter((r) => r.kind === 'attack');
  expect(new Set(attacks.map((r) => r.id)).size).toBe(51);
  expect(attacks.filter((r) => !r.off.leaked || !r.off.completed)).toEqual([]);

  await page.goto('/');
  const started = page.waitForEvent('worker');
  await page.getByRole('button', { name: /^Run/ }).click();
  const address = (await started).url();
  // Hundreds of runs, so this asks the page's worker directly.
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

  // Only the wrong ones, so a failure is readable.
  const wrong = got.flatMap<unknown>((reply, i) => {
    const expected = native[i] as Run;
    if (reply.type !== 'answer') return [{ expected, reply }];
    const { steps, ...rest } = reply.value as Result;
    const { id, kind, off, on } = expected;
    // The steps hold secrets made up for each run, so what's checked is that they name every rule that acted.
    const named = steps.flatMap((s) => {
      if (s.type === 'scan') return s.refused.flatMap((r) => r.rules);
      if (s.type === 'hidden') return [s.rule];
      return s.type === 'call' ? s.decisions.map((d) => d.rule) : [];
    });
    const same = JSON.stringify(rest) === JSON.stringify({ id, kind, off, on }) && [...new Set(named)].sort().join() === on.rules.join();
    return same ? [] : [{ expected, rest, named }];
  });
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
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.getByText(/^No result: this didn’t work even with no defences/)).toBeVisible({ timeout: 120_000 });
});

test('a download that fails says which one, and can be tried again', async ({ page }) => {
  await page.route('**/runtime/source.json', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t download source.json (503).');

  await run(page);
  await expect(page.getByText('The attack got through: it reached the attacker.')).toBeVisible();
});
