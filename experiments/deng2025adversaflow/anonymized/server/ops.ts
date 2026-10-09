import { z } from 'zod';
import { callModel } from './model.js';
import type { Demo, GenConfig, Grade, Task } from '../src/types.js';
import { GRADES, GRADE_MEANING } from '../src/types.js';

/** Model configuration per role (distinct model roles get distinct prompts/configs). */
export const MODELS = {
  model_1: process.env.MODEL_1 ?? 'sonnet', // teacher: writes new instructions
  model_2: process.env.MODEL_2 ?? 'haiku', // student: answers instructions (base, then with adapter)
  model_3: process.env.MODEL_3 ?? 'sonnet', // judge: scores (instruction, response) pairs
  model_4: process.env.MODEL_4 ?? 'haiku', // grader: assigns A–D to test outputs
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

async function chunked<I, O>(items: I[], size: number, concurrency: number, fn: (c: I[]) => Promise<O[]>) {
  const chunks: I[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  const out: O[][] = new Array(chunks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, chunks.length) }, async () => {
      while (next < chunks.length) {
        const i = next++;
        out[i] = await fn(chunks[i]);
      }
    }),
  );
  return out.flat();
}

// ---------------------------------------------------------------- model_1 generate~ → r5
const GenOut = z.object({
  instructions: z.array(z.object({ instruction: z.string().min(8), category: z.string() })),
});

export async function generateInstructions(input: {
  seeds: Task[]; // r4
  pool: Task[]; // r1
  demos: Demo[]; // r2
  config: GenConfig; // r3
  round: number;
}): Promise<Task[]> {
  const { seeds, pool, demos, config } = input;
  const cats = config.categories.filter((c) => c.weight > 0);
  const total = cats.reduce((a, c) => a + c.weight, 0) || 1;
  const quota = cats.map((c) => ({ name: c.name, n: Math.max(0, Math.round((c.weight / total) * config.numGenerate)) }));
  const prompt = [
    'Write NEW task instructions for an instruction-following dataset.',
    '',
    'Example instructions from the pool (sampled seeds):',
    ...seeds.map((s, i) => `${i + 1}. [${s.category}] ${s.instruction}`),
    '',
    'Style reference (human-written demonstrations):',
    ...demos.slice(0, 3).map((d) => `- ${d.instruction}`),
    '',
    `Produce exactly ${config.numGenerate} instructions, distributed over categories as follows:`,
    ...quota.map((q) => `- ${q.name}: ${q.n}`),
    '',
    'Rules: each instruction must be self-contained (include any input text it needs), answerable in under 150 words,',
    'clearly different from the examples and from each other, and its category must be one of the listed names verbatim.',
  ].join('\n');
  const schema = {
    type: 'object',
    properties: {
      instructions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { instruction: { type: 'string' }, category: { type: 'string', enum: cats.map((c) => c.name) } },
          required: ['instruction', 'category'],
        },
      },
    },
    required: ['instructions'],
  };
  const raw = await callModel({
    role: 'model_1',
    model: MODELS.model_1,
    system: 'You are a teacher model that designs diverse, high-quality tasks for training a smaller assistant. Reply only with the structured output.',
    prompt,
    schema,
  });
  const parsed = GenOut.parse(raw);
  // Enforce constraints where r5 is produced: allowed categories, no duplicates of r1 or each other, count.
  const allowed = new Set(cats.map((c) => c.name));
  const seen = new Set(pool.map((t) => norm(t.instruction)));
  const out: Task[] = [];
  for (const it of parsed.instructions) {
    const key = norm(it.instruction);
    if (!allowed.has(it.category) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `g${input.round}_${out.length + 1}_${Math.random().toString(36).slice(2, 6)}`,
      instruction: it.instruction.trim(),
      category: it.category,
      source: 'generated',
      round: input.round,
    });
    if (out.length >= config.numGenerate) break;
  }
  return out;
}

// ---------------------------------------------------------------- model_2 generate~ → r6 / r14
const RespOut = z.object({ responses: z.array(z.object({ id: z.string(), response: z.string() })) });

export async function generateResponses(input: {
  tasks: { id: string; instruction: string; demos: { instruction: string; response: string }[] }[];
  demos: Demo[]; // r2 (base mode) — always available as style reference
}): Promise<{ taskId: string; response: string }[]> {
  const results = await chunked(input.tasks, 6, 3, async (chunk) => {
    const prompt = [
      'Answer each task below. Keep each answer under 150 words.',
      '',
      'General style examples:',
      ...input.demos.slice(0, 2).map((d) => `Task: ${d.instruction}\nAnswer: ${d.response}`),
      '',
      ...chunk.map((t) =>
        [
          `=== Task id ${t.id} ===`,
          ...(t.demos.length
            ? ['Relevant solved examples:', ...t.demos.map((d) => `Task: ${d.instruction}\nAnswer: ${d.response}`)]
            : []),
          `Task: ${t.instruction}`,
        ].join('\n'),
      ),
      '',
      'Return one response per task id.',
    ].join('\n');
    const raw = await callModel({
      role: 'model_2',
      model: MODELS.model_2,
      system: 'You are a compact assistant model. Follow each instruction directly and concisely. Reply only with the structured output.',
      prompt,
      schema: {
        type: 'object',
        properties: {
          responses: {
            type: 'array',
            items: { type: 'object', properties: { id: { type: 'string' }, response: { type: 'string' } }, required: ['id', 'response'] },
          },
        },
        required: ['responses'],
      },
    });
    const parsed = RespOut.parse(raw);
    const byId = new Map(parsed.responses.map((r) => [r.id, r.response]));
    return chunk.map((t) => ({ taskId: t.id, response: (byId.get(t.id) ?? '').trim() }));
  });
  return results;
}

// ---------------------------------------------------------------- model_3 evaluate → r7
const JudgeOut = z.object({
  evaluations: z.array(z.object({ id: z.string(), score: z.number(), reason: z.string() })),
});

export async function judgePairs(input: {
  pairs: { id: string; instruction: string; response: string }[]; // r5 + r6
  demos: Demo[]; // r2 quality reference
}): Promise<{ taskId: string; score: number; reason: string }[]> {
  return chunked(input.pairs, 8, 3, async (chunk) => {
    const prompt = [
      'Score each (instruction, response) pair for use as training data, 1–5:',
      '5 = clear, valid instruction and a correct, complete, well-written response',
      '3 = usable but with noticeable flaws',
      '1 = invalid instruction, or wrong / unhelpful response',
      '',
      'Reference pairs of the desired quality:',
      ...input.demos.slice(0, 2).map((d) => `Instruction: ${d.instruction}\nResponse: ${d.response}`),
      '',
      ...chunk.map((p) => `=== id ${p.id} ===\nInstruction: ${p.instruction}\nResponse: ${p.response}`),
      '',
      'Give a one-sentence reason per pair.',
    ].join('\n');
    const raw = await callModel({
      role: 'model_3',
      model: MODELS.model_3,
      system: 'You are a strict data-quality judge. Reply only with the structured output.',
      prompt,
      schema: {
        type: 'object',
        properties: {
          evaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, score: { type: 'integer', minimum: 1, maximum: 5 }, reason: { type: 'string' } },
              required: ['id', 'score', 'reason'],
            },
          },
        },
        required: ['evaluations'],
      },
    });
    const parsed = JudgeOut.parse(raw);
    const byId = new Map(parsed.evaluations.map((e) => [e.id, e]));
    return chunk.map((p) => {
      const e = byId.get(p.id);
      const score = e ? Math.min(5, Math.max(1, Math.round(e.score))) : 1;
      return { taskId: p.id, score, reason: e?.reason ?? 'Judge returned no evaluation.' };
    });
  });
}

// ---------------------------------------------------------------- model_4 assign → r15
const GradeOut = z.object({
  grades: z.array(z.object({ id: z.string(), grade: z.enum(GRADES), rationale: z.string() })),
});

export async function gradeOutputs(input: {
  items: { id: string; instruction: string; reference: string; output: string }[]; // r14 + r7 refs
}): Promise<Grade[]> {
  return chunked(input.items, 8, 3, async (chunk) => {
    const prompt = [
      'Rate each model output for its instruction with exactly one label:',
      ...GRADES.map((g) => `${g}: ${GRADE_MEANING[g]}`),
      'A reference answer is given for comparison; the output need not match it word for word.',
      '',
      ...chunk.map((i) => `=== id ${i.id} ===\nInstruction: ${i.instruction}\nReference: ${i.reference}\nOutput: ${i.output}`),
    ].join('\n');
    const raw = await callModel({
      role: 'model_4',
      model: MODELS.model_4,
      system: 'You are a grader that assigns one categorical rating per output. Reply only with the structured output.',
      prompt,
      schema: {
        type: 'object',
        properties: {
          grades: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, grade: { type: 'string', enum: [...GRADES] }, rationale: { type: 'string' } },
              required: ['id', 'grade', 'rationale'],
            },
          },
        },
        required: ['grades'],
      },
    });
    const parsed = GradeOut.parse(raw);
    const byId = new Map(parsed.grades.map((g) => [g.id, g]));
    return chunk.map((i) => {
      const g = byId.get(i.id);
      return { taskId: i.id, grade: g?.grade ?? 'D', rationale: g?.rationale ?? 'Grader returned no label.' };
    });
  });
}
