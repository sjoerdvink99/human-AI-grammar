// The single entry point for every model step. Swap providers with MODEL_PROVIDER=claude|local.
//  - claude: the locally installed Claude Code CLI (`claude -p --output-format json`), CLAUDECODE removed from env.
//  - local:  deterministic weighted logistic regression (useful offline and in tests).
import { spawn } from 'node:child_process';
import os from 'node:os';
import { FEATURE_NAMES, type FeatureVector } from '../../shared/features.ts';
import type { OverusePrediction, TrainingData } from '../../shared/types.ts';

export type ModelTask =
  | { task: 'train'; prompt: string; trainingData: TrainingData }
  | { task: 'assign'; prompt: string; model: { intercept: number; weights: FeatureVector; means: FeatureVector; stds: FeatureVector; threshold: number }; features: FeatureVector };

export const PROVIDER = (process.env.MODEL_PROVIDER ?? 'claude') as 'claude' | 'local';

/** Returns the raw JSON text produced by the model for the given task. */
export async function callModel(req: ModelTask): Promise<string> {
  if (PROVIDER === 'local') return JSON.stringify(localModel(req));
  return callClaudeCli(req.prompt);
}

function callClaudeCli(prompt: string, timeoutMs = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000)): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('claude CLI timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude CLI exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`could not parse claude CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extracts the first JSON object from a model reply (tolerates code fences / surrounding prose). */
export function parseJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}

// ---------------- local provider ----------------

function sigmoid(x: number) { return 1 / (1 + Math.exp(-x)); }

function localModel(req: ModelTask): unknown {
  if (req.task === 'assign') {
    const { model, features } = req;
    let logit = model.intercept;
    for (const f of FEATURE_NAMES) logit += model.weights[f] * ((features[f] - model.means[f]) / (model.stds[f] || 1));
    const p = sigmoid(logit);
    const out: OverusePrediction = { label: p >= model.threshold ? 'overuse' : 'not_overuse', probability: Math.round(p * 1000) / 1000 };
    return out;
  }
  const { rows, means, stds } = req.trainingData;
  const X = rows.map((r) => FEATURE_NAMES.map((f) => (r.features[f] - means[f]) / (stds[f] || 1)));
  const y = rows.map((r) => (r.overuse ? 1 : 0));
  const w = rows.map((r) => r.weight);
  const W = w.reduce((a, b) => a + b, 0);
  const beta = new Array(FEATURE_NAMES.length).fill(0);
  let b0 = 0;
  const lr = 0.5;
  const l2 = 0.01;
  for (let it = 0; it < 600; it++) {
    const g = new Array(beta.length).fill(0);
    let g0 = 0;
    for (let i = 0; i < X.length; i++) {
      const p = sigmoid(b0 + X[i].reduce((s, v, j) => s + v * beta[j], 0));
      const e = (p - y[i]) * w[i];
      g0 += e;
      for (let j = 0; j < beta.length; j++) g[j] += e * X[i][j];
    }
    b0 -= (lr * g0) / W;
    for (let j = 0; j < beta.length; j++) beta[j] -= lr * (g[j] / W + l2 * beta[j]);
  }
  const weights = {} as FeatureVector;
  FEATURE_NAMES.forEach((f, j) => (weights[f] = Math.round(beta[j] * 1000) / 1000));
  return { intercept: Math.round(b0 * 1000) / 1000, weights, threshold: 0.5, rationale: 'Weighted L2-regularised logistic regression (local provider).' };
}
