// The one entry point for every model step: callModel(task, input) -> parsed JSON.
// Provider "claude" (default) runs the locally installed Claude Code CLI:
//   claude -p --output-format json   (prompt on stdin, CLAUDECODE removed from env)
// Provider "local" (MODEL_PROVIDER=local) is a deterministic logistic regression that is used
// offline and in tests. To swap providers, add an entry to PROVIDERS.
import { spawn } from 'node:child_process';
import os from 'node:os';
import { PROMPTS } from './prompts.js';
import { NUMERIC_FEATURES, CATEGORICAL_FEATURES } from './features.js';
import { CATEGORIES, LOCATIONS } from './device.js';

export async function callModel(task, input) {
  const name = process.env.MODEL_PROVIDER || 'claude';
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`Unknown MODEL_PROVIDER ${name}`);
  return provider(task, input);
}

const PROVIDERS = {
  claude: async (task, input) => {
    const prompt = PROMPTS[task](input);
    const text = await runClaude(prompt);
    return extractJson(text);
  },
  local: async (task, input) => LOCAL[task](input),
};

function runClaude(prompt, timeoutMs = Number(process.env.CLAUDE_TIMEOUT_MS || 240000)) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('claude CLI timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`Could not parse claude CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`Model returned no JSON object: ${text.slice(0, 200)}`);
  return JSON.parse(body.slice(start, end + 1));
}

// ---------- local provider ----------
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

const LOCAL = {
  train({ rows, stats }) {
    const numeric = Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, 0]));
    const cats = { app_category: Object.fromEntries(CATEGORIES.map((c) => [c, 0])), location: Object.fromEntries(LOCATIONS.map((c) => [c, 0])) };
    let b = 0;
    const lr = 0.1, l2 = 0.01;
    for (let epoch = 0; epoch < 300; epoch++) {
      const gN = Object.fromEntries(NUMERIC_FEATURES.map((f) => [f, 0]));
      const gC = { app_category: {}, location: {} };
      let gB = 0;
      for (const r of rows) {
        let z = b;
        for (const f of NUMERIC_FEATURES) z += numeric[f] * (r[f] - stats[f].mean) / stats[f].std;
        for (const c of CATEGORICAL_FEATURES) z += cats[c][r[c]] ?? 0;
        const err = sigmoid(z) - (r.label === 'overuse' ? 1 : 0);
        gB += err;
        for (const f of NUMERIC_FEATURES) gN[f] += err * (r[f] - stats[f].mean) / stats[f].std;
        for (const c of CATEGORICAL_FEATURES) gC[c][r[c]] = (gC[c][r[c]] ?? 0) + err;
      }
      const n = rows.length;
      b -= lr * gB / n;
      for (const f of NUMERIC_FEATURES) numeric[f] -= lr * (gN[f] / n + l2 * numeric[f]);
      for (const c of CATEGORICAL_FEATURES) for (const k of Object.keys(cats[c])) cats[c][k] -= lr * ((gC[c][k] ?? 0) / n + l2 * cats[c][k]);
    }
    return { intercept: b, numeric_weights: numeric, categorical_weights: cats, threshold: 0.5, notes: 'Local gradient-descent logistic regression.' };
  },
  assign({ model, features }) {
    let z = model.intercept;
    for (const f of NUMERIC_FEATURES) z += model.numeric_weights[f] * (features[f] - model.scaling[f].mean) / model.scaling[f].std;
    for (const c of CATEGORICAL_FEATURES) z += model.categorical_weights[c][features[c]] ?? 0;
    const p = sigmoid(z);
    return { label: p >= model.threshold ? 'overuse' : 'not_overuse', probability: p };
  },
};
