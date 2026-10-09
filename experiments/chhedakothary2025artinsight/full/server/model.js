// The single model-provider boundary. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p`).
// To swap providers, replace the body of callModel() and keep its contract:
//   callModel({ system, prompt, imagePaths, schema }) -> Promise<object matching schema>
import { spawn } from 'node:child_process';
import path from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

export async function callModel({ system, prompt, imagePaths = [], schema }) {
  if (process.env.MODEL_PROVIDER === 'stub') return stubModel({ prompt, schema });

  const dirs = [...new Set(imagePaths.map((p) => path.dirname(path.resolve(p))))];
  const imageText = imagePaths.length
    ? `\n\nFirst use the Read tool to view the artwork image at: ${imagePaths.map((p) => path.resolve(p)).join(', ')}`
    : '';
  const args = [
    '-p', prompt + imageText,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--no-session-persistence',
    '--tools', imagePaths.length ? 'Read' : '',
    '--allowedTools', 'Read',
  ];
  for (const d of dirs) args.push('--add-dir', d);
  if (system) args.push('--append-system-prompt', system);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: dirs[0] || process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Model returned no structured output');
  return JSON.parse(m[0]);
}

// Deterministic stand-in used by tests and offline demos (MODEL_PROVIDER=stub).
function stubModel({ prompt }) {
  const withChild = prompt.includes('CHILD EXPLANATION');
  const suffix = withChild ? ' The artist explained it is their family at the park.' : '';
  return {
    title: 'Sunny Day',
    descriptive_description: 'A crayon drawing on white paper with a yellow sun in the top left corner and green grass along the bottom.' + suffix,
    creative_description: 'A bright, cheerful world where the sun is smiling down on everyone.' + suffix,
    questions: withChild
      ? ['Who is in the park with you?', 'What game are you playing?', 'What would you add next time?']
      : ['What is your favorite part?', 'What is the sun thinking?', 'Where is this place?'],
  };
}
