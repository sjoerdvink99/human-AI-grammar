// Single model-provider entry point. Swap the body of callModel() to change provider.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300000);

/**
 * Call the model.
 * @param {object} opts
 * @param {string} opts.prompt   user prompt text
 * @param {string} [opts.system] system prompt appended to the provider's default
 * @param {{name:string, data:Buffer}[]} [opts.files] files (e.g. images) the model may read
 * @returns {Promise<string>} the model's final text
 */
export async function callModel({ prompt, system, files = [] }) {
  const workdir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let fullPrompt = prompt;
    if (files.length) {
      const paths = [];
      for (const f of files) {
        const p = path.join(workdir, f.name);
        await writeFile(p, f.data);
        paths.push(p);
      }
      fullPrompt =
        `Attached files (open each with the Read tool before answering):\n${paths.map((p) => `- ${p}`).join('\n')}\n\n` +
        prompt;
    }
    const args = ['-p', fullPrompt, '--output-format', 'json'];
    if (system) args.push('--append-system-prompt', system);
    // Only the Read tool (for attached images) is ever permitted.
    if (files.length) args.push('--allowedTools', 'Read');
    args.push('--disallowedTools', `Bash,Edit,Write,WebFetch,WebSearch,Task,NotebookEdit${files.length ? '' : ',Read'}`);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise((resolve, reject) => {
      const child = spawn(CLAUDE_BIN, args, { cwd: workdir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error('Model call timed out'));
      }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });

    let parsed;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error('Could not parse claude CLI JSON output');
    }
    if (parsed.is_error) throw new Error(`Model error: ${parsed.result || parsed.subtype}`);
    return String(parsed.result ?? '');
  } finally {
    rm(workdir, { recursive: true, force: true }).catch(() => {});
  }
}
