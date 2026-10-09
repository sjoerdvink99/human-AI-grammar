// The single provider boundary: every [model ...] step goes through callModel().
// Swap this implementation to change provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {string} prompt  full prompt text
 * @param {{system?: string}} [opts]
 * @returns {Promise<string>} model text output
 */
export async function callModel(prompt, opts = {}) {
  if (process.env.MOCK_MODEL) return mockModel(prompt);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (MODEL) args.push('--model', MODEL);
  if (opts.system) args.push('--system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'model error'));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract and parse the first JSON value in a model reply. */
export function parseJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model expecting JSON; validate with `check`, retry once on failure. */
export async function callModelJson(prompt, check, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(attempt ? `${prompt}\n\nYour previous reply was invalid (${lastErr.message}). Reply with valid JSON only.` : prompt, opts);
    try {
      const value = parseJson(text);
      check(value);
      return value;
    } catch (e) { lastErr = e; }
  }
  throw new Error(`model output failed validation: ${lastErr.message}`);
}

// Deterministic stand-in used by tests / offline demo (MOCK_MODEL=1).
function mockModel(prompt) {
  if (prompt.includes('TASK: TITLE_CANDIDATES')) return '["The Salt Clock", "Low Tide", "What the Lighthouse Kept"]';
  if (prompt.includes('TASK: TITLE')) return 'The Salt Clock';
  if (prompt.includes('TASK: CHARACTERS_ADD')) return '[{"name":"Ines","description":"The harbourmaster, who knows more than she says."}]';
  if (prompt.includes('TASK: CHARACTERS')) return '[{"name":"Mara","description":"A lighthouse keeper."},{"name":"Tom","description":"Her estranged brother."}]';
  if (prompt.includes('TASK: PLOT_CONTINUE')) return '[{"place":"Harbour","plotElement":"Resolution","beat":"Mara lets the light go dark."}]';
  if (prompt.includes('TASK: PLOT')) return '[{"place":"Lighthouse","plotElement":"Exposition","beat":"Mara tends the lamp."},{"place":"Harbour","plotElement":"Inciting incident","beat":"Tom returns."}]';
  if (prompt.includes('TASK: LOCATION')) return 'A wind-scoured place that smells of salt and diesel.';
  if (prompt.includes('TASK: DIALOGUE_CONTINUE')) return 'MARA\nThen stay.';
  if (prompt.includes('TASK: DIALOGUE')) return 'MARA\nYou came back.\n\nTOM\nFor a day.';
  return 'ok';
}
