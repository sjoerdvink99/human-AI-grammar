// Walks process 1 end to end against the running server (real model calls), then processes 3–6 tool steps.
import { defaultConfig, seedDemos, seedPool } from '../src/seed';
import { sampleSeeds, splitAccepted, formatRecords, expandPoolWithHard, applyConfigEdit, expandPoolWithSelection, correctionToRecord } from '../src/tools/data';
import { retrieveDemos, trainAdapter, exportCheckpoint } from '../src/tools/train';
import { evaluateRound, errorAnalysis } from '../src/tools/evaluate';
import { embedTexts } from '../src/tools/embed';
import { pca2d } from '../src/tools/project';
import type { JudgeRow, Task, Grade } from '../src/types';

const BASE = process.env.BASE ?? 'http://localhost:8787';
async function post<T>(p: string, b: unknown): Promise<T> {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
}
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);

const pool = seedPool(), demos = seedDemos(), config = { ...defaultConfig(), numGenerate: 16 };
const seeds = sampleSeeds(pool, config, 1); log(`r4 seeds: ${seeds.length}`);
const generated = await post<Task[]>('/api/model_1/generate', { seeds, pool, demos, config, round: 1 }); log(`r5 generated: ${generated.length}; e.g. ${generated[0]?.instruction}`);
const base = await post<{ taskId: string; response: string }[]>('/api/model_2/generate', { tasks: generated.map((t) => ({ id: t.id, instruction: t.instruction, demos: [] })), demos }); log(`r6 responses: ${base.filter((b) => b.response).length}`);
const resp = new Map(base.map((b) => [b.taskId, b.response]));
const scores = await post<{ taskId: string; score: number; reason: string }[]>('/api/model_3/evaluate', { pairs: generated.map((t) => ({ id: t.id, instruction: t.instruction, response: resp.get(t.id) })), demos });
const sc = new Map(scores.map((s) => [s.taskId, s]));
const judged: JudgeRow[] = generated.map((t) => ({ taskId: t.id, instruction: t.instruction, category: t.category, response: resp.get(t.id) ?? '', score: sc.get(t.id)!.score, pass: sc.get(t.id)!.score >= config.passThreshold, reason: sc.get(t.id)!.reason }));
log(`r7 judged: ${judged.filter((j) => j.pass).length}/${judged.length} pass`);
const split = splitAccepted(judged, config, 1); log(`r8/r9/r10: ${split.train.length}/${split.val.length}/${split.test.length}`);
const records = formatRecords(split.train, judged);
const jm = new Map(judged.map((j) => [j.taskId, j]));
const { lossCurve, adapter } = trainAdapter(records, split.val.map((v) => ({ prompt: jm.get(v.taskId)!.instruction, completion: jm.get(v.taskId)!.response })), config);
log(`r12 loss ${lossCurve[0].toFixed(4)} → ${lossCurve.at(-1)!.toFixed(4)}`);
const testOutputs = await post<{ taskId: string; response: string }[]>('/api/model_2/generate', { tasks: split.test.map((t) => ({ id: t.taskId, instruction: jm.get(t.taskId)!.instruction, demos: retrieveDemos(adapter, jm.get(t.taskId)!.instruction, config.k) })), demos });
log(`r14 outputs: ${testOutputs.length}`);
const grades = await post<Grade[]>('/api/model_4/assign', { items: testOutputs.map((o) => ({ id: o.taskId, instruction: jm.get(o.taskId)!.instruction, reference: jm.get(o.taskId)!.response, output: o.response })) });
log(`r15 grades: ${grades.map((g) => g.grade).join('')}`);
const ev = evaluateRound({ testOutputs, grades, test: split.test, judged, lossCurve, adapter });
log(`r16: ${ev.metrics.map((m) => `${m.metric}=${m.value.toFixed(2)}`).join(', ')}`);
const pool2 = expandPoolWithHard(pool, ev.results, 1); log(`loop expand r1: ${pool.length} → ${pool2.length}`);
// process 3
const cfg2 = applyConfigEdit(config, { categories: config.categories.map((c) => ({ ...c, weight: c.name === 'coding' ? 2 : 1 })), numGenerate: 20 }); log(`r3_2 coding weight ${cfg2.categories.find((c) => c.name === 'coding')!.weight}`);
// process 4
const pts = pca2d(embedTexts([...pool, ...generated].map((t) => t.instruction))); log(`r28 points: ${pts.length}`);
log(`r1_2 size: ${expandPoolWithSelection(pool, generated.slice(0, 3)).length}`);
// process 5
const r31 = errorAnalysis(ev.results, adapter); log(`r31: ${JSON.stringify(r31.map((r) => [r.category, r.failures]))}`);
const row = ev.results[0];
const { adapter: a2 } = trainAdapter([...adapter.records, correctionToRecord({ taskId: row.taskId, instruction: row.instruction, category: row.category, response: row.reference })], [], { epochs: 5, learningRate: 2 }, adapter);
log(`r13_2 records ${a2.records.length}, version ${a2.version}`);
// process 6
log(`r39 weights at epoch 5: ${exportCheckpoint(adapter, 5).length}`);
