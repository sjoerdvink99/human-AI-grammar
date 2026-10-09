import { describe, expect, it } from 'vitest';
import { delegate, executeCommand, getResult, listStates } from '../server/scheduler.ts';
import { generateTerrain } from '../shared/terrain.ts';
import { DEFAULT_PARAMS } from '../shared/types.ts';
import { composeScenarioSpec, translateSpecToWorkflow } from '../src/tools/tool1.ts';

const N = 16;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('tool_2 scheduler', () => {
  it('delegates jobs, executes them in workers, and applies commands', async () => {
    const spec = composeScenarioSpec({ ...DEFAULT_PARAMS, steps: 60, members: 3, pacingMs: 20 }, [{ id: 'a', kind: 'source', x0: 0, y0: 6, x1: 3, y1: 9 }], generateTerrain(N), N, { name: 'S', parentId: null, version: 1 });
    const jobs = delegate(spec, translateSpecToWorkflow(spec));
    expect(jobs).toHaveLength(3);
    expect(jobs[0].params.inflowRate).toBe(spec.params.inflowRate); // control run unperturbed
    await wait(300);
    const [cancelled] = executeCommand([jobs[2].jobId], 'cancel');
    expect(["running","cancelled","queued"]).toContain(cancelled.status);
    for (let i = 0; i < 100 && listStates().some((s) => s.status === 'running' || s.status === 'queued'); i++) await wait(100);
    const st = Object.fromEntries(listStates().map((s) => [s.jobId, s.status]));
    expect(st[jobs[0].jobId]).toBe('done');
    expect(st[jobs[2].jobId]).toBe('cancelled');
    expect(getResult(jobs[0].jobId)!.area).toHaveLength(60);
    executeCommand([jobs[2].jobId], 'rerun');
    for (let i = 0; i < 100 && listStates().some((s) => s.status !== 'done'); i++) await wait(100);
    expect(getResult(jobs[2].jobId)).not.toBeNull();
  }, 20000);
});
