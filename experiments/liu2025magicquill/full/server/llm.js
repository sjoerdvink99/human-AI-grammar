// Single provider function for every model step. Swap the body to change provider.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300_000);

/**
 * Call a model with text and optional images.
 * @param {object} opts
 * @param {string} opts.role     a label for logs, e.g. "model_1 generate"
 * @param {string} opts.system   system instructions
 * @param {string} opts.prompt   user prompt; refer to images by the names given in `images`
 * @param {{name:string, png:Buffer}[]} [opts.images]
 * @returns {Promise<string>} the model's final text
 */
export async function callModel({ role, system, prompt, images = [] }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    const listed = [];
    for (const img of images) {
      const file = path.join(dir, img.name);
      await writeFile(file, img.png);
      listed.push(`- ${img.name}: ${file}`);
    }
    const full =
      (images.length
        ? `First use the Read tool to view each of these image files:\n${listed.join('\n')}\n\n`
        : '') + prompt;
    const args = [
      '-p', full,
      '--output-format', 'json',
      '--append-system-prompt', system,
      '--allowedTools', 'Read',
      '--disallowedTools', 'Bash,Edit,Write,WebFetch,WebSearch,Task,NotebookEdit',
      '--add-dir', dir,
    ];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const t0 = Date.now();
    const out = await run('claude', args, { cwd: dir, env });
    let parsed;
    try {
      parsed = JSON.parse(out);
    } catch {
      throw new Error(`${role}: could not parse CLI output`);
    }
    if (parsed.is_error) throw new Error(`${role}: ${parsed.result || 'model error'}`);
    console.log(`[${role}] ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return String(parsed.result ?? '');
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)); }, TIMEOUT_MS);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${cmd} exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
}
