// Model provider. Every model step goes through callModel (model_1) or generateImage (model_2).
// To swap provider, replace the body of runClaudeCli / generateImage; the rest of the app is unaffected.
import { spawn } from 'node:child_process';
import os from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240_000);
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

/**
 * Call the language model with a system prompt, a user prompt and a JSON schema for structured output.
 * @param {{system: string, prompt: string, schema: object, model?: string}} req
 * @returns {Promise<object>} the parsed structured output
 */
export async function callModel({ system, prompt, schema, model = process.env.CLAUDE_MODEL }) {
  const stdout = await runClaudeCli({ system, prompt, schema, model });
  return parseCliOutput(stdout);
}

/**
 * model_2 [generate]~ : text-to-image. No image API is available in this environment,
 * so the language model draws an SVG instead. Replace this function to use a real T2I model.
 * @param {{prompt: string, kind: 'object'|'background'}} req
 * @returns {Promise<string>} raw SVG markup (validated/sanitised by the caller)
 */
export async function generateImage({ prompt, kind }) {
  const system = [
    'You are a text-to-image generator that outputs vector illustrations as SVG markup.',
    'Return one complete, standalone SVG document using viewBox="0 0 512 512".',
    'Use only basic shapes, paths, gradients and groups. No <script>, no <foreignObject>, no external images or fonts, no text unless explicitly requested.',
    kind === 'background'
      ? 'This is a BACKGROUND: cover the entire 512x512 canvas edge to edge.'
      : 'This is an isolated OBJECT: leave the background transparent (no full-canvas rectangle) and centre the object with some margin.',
    'Make it recognisable and reasonably detailed (aim for 20-80 elements).',
  ].join('\n');
  const out = await callModel({
    system,
    prompt: `Image prompt: ${prompt}`,
    schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
    model: process.env.IMAGE_MODEL || process.env.CLAUDE_MODEL,
  });
  return out.svg;
}

/** Spawn `claude -p --output-format json` with CLAUDECODE removed from the environment. */
function runClaudeCli({ system, prompt, schema, model }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--system-prompt', system];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (model) args.push('--model', model);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start Claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) reject(new Error(`Claude CLI exited with ${code}: ${stderr.slice(0, 500)}`));
      else resolve(stdout);
    });
    child.stdin.end(prompt);
  });
}

/** Parse the CLI's JSON envelope into the structured output object. Exported for tests. */
export function parseCliOutput(stdout) {
  let env;
  try {
    env = JSON.parse(stdout);
  } catch {
    throw new Error(`Claude CLI returned non-JSON output: ${String(stdout).slice(0, 300)}`);
  }
  if (env.is_error) throw new Error(`Model error: ${env.result || env.subtype || 'unknown'}`);
  if (env.structured_output && typeof env.structured_output === 'object') return env.structured_output;
  const text = String(env.result || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON object.');
  try {
    return JSON.parse(match[0]);
  } catch {
    throw new Error('Model returned invalid JSON.');
  }
}
