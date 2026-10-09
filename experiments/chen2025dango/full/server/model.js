// The single model-provider function. Every model step (model_1, model_2, model_3)
// goes through callModel(); swap this file to use a different provider.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const MODEL = process.env.SYSTEMX_MODEL || ''; // empty → CLI default model
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 240000);

/**
 * Call a language model and return a JSON object that matches `schema`.
 * @param {{role:string, system:string, prompt:string, schema:object}} req
 * @returns {Promise<object>}
 */
export async function callModel({ role, system, prompt, schema }) {
  if (process.env.SYSTEMX_FAKE_MODEL) {
    const { fakeModel } = await import('./fake-model.js');
    return fakeModel({ role, system, prompt, schema });
  }
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
    '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role}: model call timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`${role}: cannot start '${CLAUDE_BIN}': ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${role}: claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`${role}: unreadable CLI output`); }
  if (envelope.is_error) throw new Error(`${role}: ${envelope.result || envelope.subtype || 'model error'}`);
  let data = envelope.structured_output;
  if (data == null) data = extractJson(envelope.result);
  if (data == null) throw new Error(`${role}: model did not return JSON`);
  console.log(`[model] ${role} ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return data;
}

function extractJson(text) {
  if (typeof text !== 'string') return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(candidate); } catch { return null; }
}
