// The single swappable model-provider function. Every [model_n op] step calls callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// spawned with CLAUDECODE removed from the environment. MODEL_PROVIDER=mock uses a deterministic stub.
import { spawn } from 'node:child_process';

// Text roles answer in seconds; SVG painting/editing roles (model_6, model_7) write long outputs.
const timeoutFor = (role) => Number(process.env.MODEL_TIMEOUT_MS || (['model_6', 'model_7'].includes(role) ? 420000 : 120000));

/**
 * @param {string} role       e.g. "model_1" — selects per-role model override MODEL_1, etc.
 * @param {string} system     system prompt for this model role/operation
 * @param {string} prompt     user prompt built only from the representations in the preceding state
 * @param {{cwd?: string, allowRead?: boolean, mock?: (prompt:string)=>string}} [opts]
 * @returns {Promise<string>} raw text result
 */
export async function callModel(role, system, prompt, opts = {}) {
  if ((process.env.MODEL_PROVIDER || 'claude-cli') === 'mock') {
    if (!opts.mock) throw new Error(`no mock for ${role}`);
    return opts.mock(prompt);
  }
  try {
    return await callClaudeCli(role, system, prompt, opts);
  } catch (e) {
    console.warn(`${role}: ${e.message} — retrying once`);
    return callClaudeCli(role, system, prompt, opts);
  }
}

function callClaudeCli(role, system, prompt, opts) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--system-prompt', system];
  const override = process.env[role.toUpperCase()];
  if (override) args.push('--model', override);
  if (opts.allowRead) args.push('--tools', 'Read', '--allowedTools', 'Read');
  else args.push('--tools', '');
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: opts.cwd || process.cwd() });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role} timed out`)); }, timeoutFor(role));
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result || 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${role} failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
