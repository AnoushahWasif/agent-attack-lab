import { vi } from 'vitest';
import { Lab, loadLimitMs, runLimitMs } from './lab';
import type { Reply, Request, Switches } from './protocol';

class FakeWorker {
  onmessage: ((event: { data: Reply }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  sent: Request[] = [];
  terminate = vi.fn();
  postMessage(request: Request) {
    this.sent.push(request);
  }
  reply(data: Reply) {
    this.onmessage?.({ data });
  }
}

function make() {
  const worker = new FakeWorker();
  const stages: string[] = [];
  const lab = new Lab(worker as unknown as Worker, (s) => stages.push(s));
  return { worker, lab, stages };
}

const switches: Switches = { on: ['leaks'], withhold: false };
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.useRealTimers());

test('stages are passed on, and answers go to whoever asked, in any order', async () => {
  const { worker, lab, stages } = make();
  worker.reply({ type: 'progress', stage: 'Downloading Python' });
  worker.reply({ type: 'ready', cases: [] });
  await expect(lab.ready).resolves.toEqual([]);
  expect(stages).toEqual(['Downloading Python']);

  const first = lab.run('a', switches);
  const second = lab.run('b', switches);
  await settled();
  expect(worker.sent).toEqual([
    { caseId: 'a', switches, id: 1 },
    { caseId: 'b', switches, id: 2 },
  ]);
  worker.reply({ type: 'answer', id: 2, value: 'second' });
  worker.reply({ type: 'error', id: 1, message: 'no such case' });
  worker.reply({ type: 'answer', id: 99, value: 'nobody asked' });

  await expect(second).resolves.toBe('second');
  await expect(first).rejects.toThrow('no such case');
  expect(worker.terminate).not.toHaveBeenCalled();
});

test('a run that takes too long stops the worker, and everything waiting or asked later hears why', async () => {
  vi.useFakeTimers();
  const { worker, lab } = make();
  worker.reply({ type: 'ready', cases: [] });
  const slow = lab.run('slow', switches);
  const behind = lab.run('behind', switches);
  const both = Promise.allSettled([slow, behind]);

  await vi.advanceTimersByTimeAsync(runLimitMs);

  expect((await both).map((r) => r.status)).toEqual(['rejected', 'rejected']);
  await expect(slow).rejects.toThrow('took too long');
  await expect(lab.run('later', switches)).rejects.toThrow('took too long');
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test.each([
  ['the worker says so', (w: FakeWorker) => w.reply({ type: 'failed', message: 'Couldn’t download source.json (404).' }), 'source.json (404)'],
  ['the worker crashes', (w: FakeWorker) => w.onerror?.({ message: '' }), 'couldn’t start'],
])('loading fails when %s', async (_, happen, message) => {
  const { worker, lab } = make();
  const waiting = lab.run('a', switches);
  happen(worker);
  await expect(lab.ready).rejects.toThrow(message);
  await expect(waiting).rejects.toThrow(message);
  expect(worker.terminate).toHaveBeenCalled();
});

test('loading that never ends is given up on, but a slow download doesn’t use up the run’s time', async () => {
  vi.useFakeTimers();
  const stuck = make();
  const failed = expect(stuck.lab.ready).rejects.toThrow('Loading took too long');
  await vi.advanceTimersByTimeAsync(loadLimitMs);
  await failed;

  const { worker, lab } = make();
  const run = lab.run('a', switches);
  await vi.advanceTimersByTimeAsync(runLimitMs * 2);
  worker.reply({ type: 'ready', cases: [] });
  await vi.advanceTimersByTimeAsync(runLimitMs - 1);
  worker.reply({ type: 'answer', id: 1, value: 'ok' });
  await expect(run).resolves.toBe('ok');
});
