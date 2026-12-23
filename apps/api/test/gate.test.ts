import { describe, expect, it } from 'vitest';
import { createGate } from '../src/lib/gate.ts';

/** 밖에서 끝낼 수 있는 일 */
function job() {
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { done, finish };
}

describe('동시에 할 수 있는 일의 수', () => {
  it('정한 수만 함께 하고 나머지는 온 순서대로 기다리며, 더 오면 BUSY로 거절한다', async () => {
    const gate = createGate(2, 1);
    const started: number[] = [];
    const jobs = [job(), job(), job()];
    const running = jobs.map((j, i) =>
      gate(async () => {
        started.push(i);
        await j.done;
        return i;
      }),
    );
    await expect(gate(async () => 3)).rejects.toMatchObject({ code: 'BUSY' });
    expect(started).toEqual([0, 1]);
    jobs[0]?.finish();
    await running[0];
    await expect.poll(() => started).toEqual([0, 1, 2]);
    for (const j of jobs) j.finish();
    expect(await Promise.all(running)).toEqual([0, 1, 2]);
  });

  it('실패한 일도 자리를 비운다', async () => {
    const gate = createGate(1, 0);
    const failed = gate(async () => {
      throw new Error('실패');
    });
    await expect(failed).rejects.toThrow('실패');
    expect(await gate(async () => 'ok')).toBe('ok');
  });
});
