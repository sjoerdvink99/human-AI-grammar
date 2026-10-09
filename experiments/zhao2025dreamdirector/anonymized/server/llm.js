// The single swap point for model providers.
// Every model step in the app goes through callModel(); replace its body to use another provider.
import { spawn } from 'node:child_process';

// model_1 = writer (text), model_2 = illustrator (SVG). Distinct configurations per design.
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1 || '',
    system:
      'You are the story-writing engine of a picture-book app used by a parent and a young child together. ' +
      'Write warm, simple, age-appropriate English. You are called as an API: reply with ONE JSON object only, ' +
      'no markdown fences, no commentary.',
  },
  model_2: {
    model: process.env.MODEL_2 || '',
    system:
      'You are an illustrator for children\'s picture books who draws exclusively in SVG. ' +
      'You are called as an API: reply with ONE JSON object only, no markdown fences, no commentary.',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Call a model role with a prompt and return the parsed JSON object it produced.
 * @param {'model_1'|'model_2'} role
 * @param {string} prompt
 * @returns {Promise<object>}
 */
export async function callModel(role, prompt) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);
  if (process.env.MOCK_MODEL) return mockModel(role, prompt);
  const text = await runClaudeCli(prompt, cfg);
  return parseJsonLoose(text);
}

function runClaudeCli(prompt, cfg) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
    '--system-prompt', cfg.system];
  if (cfg.model) args.push('--model', cfg.model);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.env.TMPDIR || '/tmp' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result || envelope.subtype}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates fences or stray prose). */
export function parseJsonLoose(text) {
  const cleaned = text.replace(/```(?:json)?/g, '').trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error('Model did not return JSON');
}

// Deterministic stand-in used by tests and by MOCK_MODEL=1 for offline UI work.
function mockModel(role, prompt) {
  const op = (prompt.match(/OPERATION: (\w+)/) || [])[1];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#bde0fe"/><circle cx="200" cy="150" r="60" fill="#ffafcc"/></svg>';
  switch (op) {
    case 'adapt': return { storySeed: 'Mia found a tiny snail in the garden after the rain. She gave it a leaf and a name: Pip.' };
    case 'extract': return { elements: ['Mia', 'snail', 'garden', 'rain', 'leaf', 'Pip'] };
    case 'ideas': return { ideas: [{ title: 'Pip\'s big trip', idea: 'Pip wants to see the pond.' }, { title: 'Rain party', idea: 'All the garden bugs dance.' }, { title: 'Lost leaf', idea: 'Pip loses the leaf.' }] };
    case 'outline': return { title: 'Pip and Mia', heroLook: 'a small snail with a swirly orange shell', outline: ['Mia finds Pip.', 'They go on a trip.', 'They come home.'] };
    case 'image_prompt': return { imagePrompt: 'A small snail with a swirly orange shell in a wet green garden, soft colours.' };
    case 'revise_prompt': return { imagePrompt: 'A small snail with a bright orange shell, bigger eyes, in a wet green garden.', changes: 'bigger eyes' };
    case 'story': return { title: 'Pip and Mia', paragraphs: ['Mia found Pip.', 'Pip was slow but brave.', 'They became best friends.'] };
    case 'pages': return { pages: ['Mia found Pip.', 'Pip was slow but brave.', 'They became best friends.', 'The end.'] };
    case 'page_prompts': return { prompts: ['p1', 'p2', 'p3', 'p4'] };
    case 'illustrate': return { svg, alt: 'a pink circle on blue' };
    default: return {};
  }
}
