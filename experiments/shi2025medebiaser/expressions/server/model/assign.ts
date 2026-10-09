// [model assign] classifier + images -> predictions (label tabular)
//
// One function, assignLabels(), with swappable providers:
//   classifier (default) — the trained classifier_1 / classifier_2 from the state assigns labels.
//   claude               — the local Claude Code CLI labels the images zero-shot (MODEL_PROVIDER=claude).
//                          It cannot use the classifier's weights, so retraining will not change its output.
import { forward, type ClassifierWeights } from '../ml/classifier.ts';
import type { Predictions } from '../../shared/types.ts';
import { callModel, extractJson } from './claude.ts';

export function providerName(): string {
  return process.env.MODEL_PROVIDER === 'claude' ? 'claude' : 'classifier';
}

export interface AssignInput {
  classifierId: string;
  weights: ClassifierWeights;
  imageIds: string[];
  labelNames: string[];
  threshold: number;
  patches: (id: string) => Float32Array;
  imageDir: string;
  onProgress?: (done: number, total: number) => void;
}

export async function assignLabels(input: AssignInput): Promise<Predictions> {
  const provider = providerName();
  const rows = provider === 'claude' ? await assignWithClaude(input) : assignWithClassifier(input);
  return { classifierId: input.classifierId, provider, threshold: input.threshold, rows };
}

function assignWithClassifier(input: AssignInput): Predictions['rows'] {
  const rows: Predictions['rows'] = {};
  for (const id of input.imageIds) rows[id] = Array.from(forward(input.weights, input.patches(id)).probs, (p) => Math.round(p * 10000) / 10000);
  return rows;
}

const BATCH = 8;

async function assignWithClaude(input: AssignInput): Promise<Predictions['rows']> {
  const rows: Predictions['rows'] = {};
  for (let i = 0; i < input.imageIds.length; i += BATCH) {
    const batch = input.imageIds.slice(i, i + BATCH);
    const prompt = [
      'You are a multi-label image classifier.',
      `Labels: ${input.labelNames.map((l) => JSON.stringify(l)).join(', ')}.`,
      'Read each of these PNG files in the current directory with the Read tool and decide, for every label, the probability (0 to 1) that it is present in the image:',
      ...batch.map((id) => `- ${id}.png`),
      'Answer with only a JSON object of the form {"predictions": {"<file name without .png>": {"<label>": <probability>, ...}, ...}}. Use exactly the given labels.',
    ].join('\n');
    const reply = await callModel(prompt, { cwd: input.imageDir, allowedTools: ['Read'] });
    const parsed = extractJson(reply) as { predictions?: Record<string, Record<string, unknown>> };
    for (const id of batch) {
      const r = parsed.predictions?.[id] ?? {};
      // validation: only known labels, numeric, clamped to [0,1]; missing labels count as absent
      rows[id] = input.labelNames.map((l) => {
        const v = Number(r[l]);
        return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
      });
    }
    input.onProgress?.(Math.min(i + BATCH, input.imageIds.length), input.imageIds.length);
  }
  return rows;
}
