// The single model-provider boundary. Every [model op] in the design goes through callModel().
// To swap provider (e.g. Anthropic API, OpenAI, local), replace the body of callModel only.
import { spawn } from 'node:child_process';

export const EVALUATORS = {
  haiku: 'Claude Haiku (fast)',
  sonnet: 'Claude Sonnet (balanced)',
  opus: 'Claude Opus (strongest)',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system?: string, prompt: string, model?: string}} args
 * @returns {Promise<string>} the model's text output
 */
export async function callModel({ system, prompt, model = 'haiku' }) {
  if (process.env.SYSTEMX_FAKE_MODEL) return fakeModel(prompt);
  if (!EVALUATORS[model]) throw new Error(`Unknown evaluator ${model}`);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--no-session-persistence'];
  if (system) args.push('--system-prompt', system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Parse the first JSON object in a model's text output. */
export function parseJsonObject(text) {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model did not return JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** Retry a model step whose output fails validation. */
export async function withRetry(fn, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(i); } catch (e) { last = e; }
  }
  throw last;
}

// Deterministic stand-in used by tests and offline demos (SYSTEMX_FAKE_MODEL=1).
function fakeModel(prompt) {
  if (prompt.includes('PROBABILITY_TASK')) {
    const m = prompt.match(/OPTIONS_JSON: (\[.*\])/);
    const opts = m ? JSON.parse(m[1]) : ['A', 'B'];
    const dist = {};
    opts.forEach((o, i) => (dist[o] = i === 0 ? 0.7 : 0.3 / Math.max(1, opts.length - 1)));
    return JSON.stringify({ probabilities: dist });
  }
  if (prompt.includes('EXTRACT_TASK')) return JSON.stringify({ explanation: 'Fake explanation.' });
  return 'Fake assessment reasoning.';
}
