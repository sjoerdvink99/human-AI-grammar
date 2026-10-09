// The single model provider entry point. Every [model_n op] in the design goes through callModel().
// Swap the provider by replacing this function; callers pass a system prompt, a user prompt,
// and a JSON schema, and get back a parsed object that matches the schema.
import { spawn } from 'node:child_process';
import os from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

export async function callModel({ system, prompt, schema, label = 'model' }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--json-schema', JSON.stringify(schema)];
  if (system) args.push('--system-prompt', system);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.end(prompt); // prompt goes over stdin so long data never hits argv limits
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${label}: model call timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${label}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`${label}: could not parse CLI output`); }
  if (envelope.is_error) throw new Error(`${label}: ${envelope.result || 'model error'}`);
  let data = envelope.structured_output;
  if (data == null) data = extractJson(envelope.result);
  console.log(`[${label}] ${Date.now() - started} ms`);
  return data;
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('model returned no output');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model output contained no JSON');
  return JSON.parse(body.slice(start));
}

