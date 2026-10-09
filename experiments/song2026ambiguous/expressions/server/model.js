// Single provider boundary for every model step. Swap the body of callModel()
// to use a different provider; callers only rely on (prompt) -> text.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call the model with a single prompt and return its text reply.
 * Uses the locally installed Claude Code CLI: `claude -p --output-format json`,
 * started with CLAUDECODE removed from the environment.
 * @param {string} prompt
 * @param {{ system?: string }} [opts]
 * @returns {Promise<string>}
 */
export async function callModel(prompt, opts = {}) {
  if (process.env.MODEL_MOCK) return mockModel(prompt);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`Model CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences / prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

// Deterministic stand-in used by tests and offline demos (MODEL_MOCK=1).
function mockModel(prompt) {
  const ids = [...prompt.matchAll(/"id":\s*"([^"]+)"/g)].map(m => m[1]).filter(id => id.startsWith('img_') || id.startsWith('lib_'));
  const placements = ids.map((id, i) => ({ imageId: id, x: 120 + i * 220, y: 380 - (i % 2) * 80, width: 220, rotation: 0, z: i }));
  return Promise.resolve(JSON.stringify({
    title: 'A Mock Scene',
    caption: 'Everything gathered in one place.',
    background: '<rect x="0" y="0" width="1024" height="500" fill="#bde3ff"/><rect x="0" y="500" width="1024" height="268" fill="#8bd17c"/><circle cx="880" cy="110" r="60" fill="#ffd23f"/>',
    placements,
  }));
}
