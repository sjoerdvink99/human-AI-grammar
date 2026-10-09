// The single model-provider function. Every model step (model_1 … model_5) goes through callModel().
// The current provider is the locally installed Claude Code CLI: `claude -p --output-format json`.
// To use another provider, change only this file.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const DEFAULT_TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt (one per model role)
 * @param {string} opts.prompt   user prompt, built only from the representations in the preceding state
 * @param {object} [opts.schema] JSON schema; when given, the validated structured output is returned
 * @param {string[]} [opts.files] image files the model may read (enables the Read tool, restricted to their directory)
 * @param {string} [opts.cwd]    working directory (required when files are given)
 * @param {string} [opts.model]  optional model alias
 * @returns {Promise<any>} structured output object (with schema) or result text
 */
export async function callModel({ system, prompt, schema, files = [], cwd, model, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const args = ['-p', '--output-format', 'json', '--no-session-persistence', '--system-prompt', system];
  if (files.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read');
  } else {
    args.push('--tools', '');
  }
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const m = model || process.env.CLAUDE_MODEL;
  if (m) args.push('--model', m);

  const fullPrompt = files.length
    ? `${prompt}\n\nUse the Read tool to look at these image files before answering:\n${files.map((f) => `- ${f}`).join('\n')}`
    : prompt;

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: cwd || process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error) throw new Error(`model error: ${parsed.result || parsed.subtype}`);
  if (schema) {
    if (parsed.structured_output) return parsed.structured_output;
    return extractJson(parsed.result);
  }
  return parsed.result;
}

/** Fallback when structured output is missing: take the first JSON object in the text. */
export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model returned no JSON object');
  return JSON.parse(candidate.slice(start, end + 1));
}
