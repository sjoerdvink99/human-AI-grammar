import type { ConfigEdit, Correction, GenConfig, JudgeRow, ResultRow, SplitRef, Task, TrainRecord } from '../types';
import { rng, shuffle } from './rng';

/** Process 1 · [tool_1 select]: r1 + r3 → r4. Weighted-by-category sampling of seed tasks from the pool. */
export function sampleSeeds(pool: Task[], config: GenConfig, round: number): Task[] {
  const rand = rng(config.rngSeed + round * 7919);
  const weight = new Map(config.categories.map((c) => [c.name, c.weight]));
  const candidates = pool.map((t) => ({ t, w: weight.get(t.category) ?? 0.5 })).filter((c) => c.w > 0);
  const chosen: Task[] = [];
  const remaining = candidates.slice();
  while (chosen.length < config.numSeeds && remaining.length) {
    const total = remaining.reduce((a, c) => a + c.w, 0);
    let r = rand() * total;
    let i = 0;
    while (i < remaining.length - 1 && (r -= remaining[i].w) > 0) i++;
    chosen.push(remaining[i].t);
    remaining.splice(i, 1);
  }
  return chosen;
}

/** Process 1 · [tool_1 select]: r7 + r3 → r8 (train), r9 (val), r10 (test). Accepted pairs only, stratified shuffle. */
export function splitAccepted(judged: JudgeRow[], config: GenConfig, round: number) {
  const rand = rng(config.rngSeed + round * 104729);
  const accepted = shuffle(
    judged.filter((j) => j.pass),
    rand,
  );
  const total = config.split.train + config.split.val + config.split.test || 1;
  const n = accepted.length;
  let nTest = Math.round((config.split.test / total) * n);
  let nVal = Math.round((config.split.val / total) * n);
  if (n >= 3) {
    nTest = Math.max(1, nTest);
    nVal = Math.max(1, nVal);
  }
  const nTrain = Math.max(0, n - nTest - nVal);
  const ref = (j: JudgeRow, split: SplitRef['split']): SplitRef => ({ taskId: j.taskId, split });
  return {
    train: accepted.slice(0, nTrain).map((j) => ref(j, 'train')),
    val: accepted.slice(nTrain, nTrain + nVal).map((j) => ref(j, 'val')),
    test: accepted.slice(nTrain + nVal).map((j) => ref(j, 'test')),
  };
}

/** Process 1 · [tool_1 modify]: r8 + r7 → r11. Format train references as prompt/completion records. */
export function formatRecords(train: SplitRef[], judged: JudgeRow[]): TrainRecord[] {
  const byId = new Map(judged.map((j) => [j.taskId, j]));
  return train
    .map((s) => byId.get(s.taskId))
    .filter((j): j is JudgeRow => !!j)
    .map((j) => ({ id: j.taskId, prompt: j.instruction, completion: j.response, category: j.category }));
}

/** Process 1 · [tool_1 expand]: r17 + r1 → r1. Failed test tasks (C/D) go back into the pool as "hard" seeds. */
export function expandPoolWithHard(pool: Task[], results: ResultRow[], round: number): Task[] {
  const have = new Set(pool.map((t) => t.id));
  const hard = results
    .filter((r) => (r.grade === 'C' || r.grade === 'D') && !have.has(r.taskId))
    .map<Task>((r) => ({ id: r.taskId, instruction: r.instruction, category: r.category, source: 'hard', round }));
  return [...pool, ...hard];
}

/** Process 4 · [tool_1 expand]: r30 + r1_1 → r1_2. Add brushed generated instructions to the pool. */
export function expandPoolWithSelection(pool: Task[], selected: Task[]): Task[] {
  const have = new Set(pool.map((t) => t.id));
  return [...pool, ...selected.filter((t) => !have.has(t.id))];
}

/** Process 3 · [tool_1 modify]: r26 + r3_1 → r3_2. */
export function applyConfigEdit(config: GenConfig, edit: ConfigEdit): GenConfig {
  return {
    ...config,
    numGenerate: Math.max(1, Math.round(edit.numGenerate)),
    categories: edit.categories
      .filter((c) => c.name.trim())
      .map((c) => ({ name: c.name.trim(), weight: Math.max(0, c.weight) })),
  };
}

/** Process 5 helper: a human correction r37 as a training record. */
export function correctionToRecord(c: Correction): TrainRecord {
  return { id: `${c.taskId}_fix`, prompt: c.instruction, completion: c.response, category: c.category };
}

/** Parse "[category] instruction" lines into tasks (r1 import). */
export function parseTaskLines(text: string, fallbackCategory = 'general'): Task[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      const m = l.match(/^\[([^\]]+)\]\s*(.+)$/);
      return {
        id: `s_${i + 1}_${Math.random().toString(36).slice(2, 6)}`,
        instruction: m ? m[2] : l,
        category: m ? m[1].trim() : fallbackCategory,
        source: 'seed' as const,
        round: 0,
      };
    });
}
