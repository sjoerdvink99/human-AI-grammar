// Single provider boundary. Swap the body of callModel() to change provider.
import { spawn } from 'node:child_process';

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call a model with a system prompt and a user prompt; returns the text reply.
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>}
 */
export function callModel({ system, prompt }) {
  if (process.env.MOCK_MODEL) return Promise.resolve(mockReply(system, prompt));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--system-prompt', system];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(j.result || 'Model error'));
        resolve(String(j.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Call a model expecting JSON; parse and validate, retrying once on invalid output. */
export async function callModelJSON(req, validate) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? req.prompt
      : `${req.prompt}\n\nYour previous reply was invalid (${lastErr.message}). Reply with ONLY the JSON object.`;
    const text = await callModel({ ...req, prompt });
    try {
      return validate(extractJSON(text));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export function extractJSON(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in reply');
  const open = t[start], close = open === '{' ? '}' : ']';
  const end = t.lastIndexOf(close);
  return JSON.parse(t.slice(start, end + 1));
}

// Deterministic stand-in used for offline testing (MOCK_MODEL=1).
function mockReply(system, prompt) {
  if (system.includes('ROLE:rewriter-candidates')) return JSON.stringify({ candidates: [
    { name: 'Formal register', instruction: 'Rewrite in a formal tone.' },
    { name: 'Bullet structure', instruction: 'Restructure as bullet points.' },
    { name: 'Add context', instruction: 'Add a sentence of background context.' } ] });
  if (system.includes('ROLE:judge-score')) return JSON.stringify({ scores: [7, 4, 9] });
  if (system.includes('ROLE:judge-verdict')) return JSON.stringify({ verdict: 'pass' });
  if (system.includes('ROLE:rewriter-batch')) {
    const n = (prompt.match(/^\[(\d+)\]/gm) || []).length;
    const k = Number((prompt.match(/variants_per_prompt: (\d+)/) || [])[1] || 1);
    return JSON.stringify({ variants: Array.from({ length: n }, (_, i) => Array.from({ length: k }, (_, j) => `Variant ${j + 1} of prompt ${i + 1}`)) });
  }
  if (system.includes('ROLE:suggester')) return JSON.stringify({ suggestions: ['Suggestion A', 'Suggestion B', 'Suggestion C'] });
  if (system.includes('ROLE:rewriter')) return 'Rewritten: ' + prompt.slice(-60);
  return 'Mock target response.';
}
