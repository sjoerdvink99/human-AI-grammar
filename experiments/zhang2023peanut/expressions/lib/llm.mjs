// Single model-provider entry point. Swap the body of callModel() to change provider.
// Current provider: the locally installed Claude Code CLI (`claude -p`).
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   role/system instructions for this model
 * @param {string} opts.prompt   user prompt
 * @param {Record<string,string>} [opts.images] filename -> data URL (png/jpeg); written to a temp dir the model may Read
 * @param {object} opts.schema   JSON schema of the expected output
 * @returns {Promise<object>} parsed structured output
 */
export async function callModel({ system, prompt, images = {}, schema }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sysx-'));
  try {
    const names = [];
    for (const [name, dataUrl] of Object.entries(images)) {
      const b64 = String(dataUrl).replace(/^data:[^,]+,/, '');
      await writeFile(path.join(dir, name), Buffer.from(b64, 'base64'));
      names.push(name);
    }
    const fullPrompt =
      (names.length ? `First use the Read tool to look at these image files in the current directory: ${names.map((n) => './' + n).join(', ')}.\n\n` : '') +
      prompt;
    const args = ['-p', fullPrompt, '--output-format', 'json', '--json-schema', JSON.stringify(schema),
      '--append-system-prompt', system];
    if (names.length) args.push('--tools', 'Read', '--allowedTools', 'Read');
    else args.push('--tools', '');
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;
    const out = await run('claude', args, { cwd: dir, env });
    let msg;
    try { msg = JSON.parse(out); } catch { throw new Error('Model CLI returned non-JSON output: ' + out.slice(0, 300)); }
    if (msg.is_error) throw new Error('Model error: ' + (msg.result || msg.subtype));
    if (msg.structured_output && typeof msg.structured_output === 'object') return msg.structured_output;
    const text = String(msg.result || '');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Model returned no JSON: ' + text.slice(0, 300));
    return JSON.parse(m[0]);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) reject(new Error(`claude exited ${code}: ${stderr.slice(0, 400)}`));
      else resolve(stdout);
    });
  });
}
