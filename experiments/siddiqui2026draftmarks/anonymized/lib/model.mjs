// The single provider boundary. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import os from 'node:os';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system: string, prompt: string, schema?: object}} req
 * @returns {Promise<{text: string, json?: any}>}
 */
export async function callModel({ system, prompt, schema }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    // Run from a neutral cwd so the CLI does not pick up this project as context.
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Could not parse CLI output'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || 'unknown'}`);
  const text = typeof envelope.result === 'string' ? envelope.result : '';
  let json = envelope.structured_output;
  if (schema && json === undefined) {
    try { json = JSON.parse(text.replace(/^```(json)?|```$/gm, '').trim()); } catch { /* validated by caller */ }
  }
  return { text, json };
}
