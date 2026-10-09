// The single model-provider function. Every model step in the design
// (model_1 decompose, model_2 extract) goes through runModel().
// Swap providers with MODEL_PROVIDER=claude (default) | local.
import { spawn } from 'node:child_process';

const PROVIDER = process.env.MODEL_PROVIDER || 'claude';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} req
 * @param {string} req.task      name of the design step, e.g. "model_1 decompose"
 * @param {string} req.system    role/configuration for this model instance
 * @param {string} req.prompt    the user prompt (built only from the preceding state)
 * @param {object} req.schema    JSON schema of the structured output
 * @param {() => object} [req.local] deterministic implementation used by the local provider
 * @returns {Promise<{output: object, provider: string, degraded?: string}>}
 */
export async function runModel(req) {
  if (PROVIDER === 'local') {
    return { output: req.local(), provider: 'local' };
  }
  try {
    const output = await callClaudeCli(req);
    return { output, provider: 'claude-cli' };
  } catch (err) {
    if (!req.local) throw err;
    console.warn(`[${req.task}] Claude CLI failed, using local fallback:`, err.message);
    return { output: req.local(), provider: 'local-fallback', degraded: String(err.message).slice(0, 300) };
  }
}

function callClaudeCli({ system, prompt, schema }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p', `${system}\n\n${prompt}`,
      '--output-format', 'json',
      '--json-schema', JSON.stringify(schema),
    ];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let errOut = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('claude CLI timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (errOut += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(`claude CLI error: ${j.result || j.subtype}`));
        let value = j.structured_output;
        if (value == null && typeof j.result === 'string') value = parseJsonLoose(j.result);
        if (value == null) return reject(new Error('claude CLI returned no structured output'));
        resolve(value);
      } catch (e) {
        reject(new Error(`claude CLI exit ${code}: ${(errOut || out).slice(0, 300)}`));
      }
    });
  });
}

function parseJsonLoose(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}
