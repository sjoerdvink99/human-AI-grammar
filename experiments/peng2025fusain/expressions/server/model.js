// The single model-provider boundary. Every model step in the design goes through runModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of runModel while keeping its signature.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300_000);

/**
 * @param {object} req
 * @param {string} req.prompt           instruction text for the model
 * @param {Record<string,string>} [req.images]  name -> PNG data URL; made available to the model
 * @returns {Promise<string>} the model's text answer
 */
export async function runModel({ prompt, images = {} }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    const paths = {};
    for (const [name, dataUrl] of Object.entries(images)) {
      const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
      if (!m) throw new Error(`image "${name}" is not a PNG data URL`);
      const p = path.join(dir, `${name.replace(/[^a-z0-9_]/gi, '')}.png`);
      await writeFile(p, Buffer.from(m[1], 'base64'));
      paths[name] = p;
    }
    const imageList = Object.entries(paths)
      .map(([n, p]) => `- ${n}: ${p}`)
      .join('\n');
    const fullPrompt = imageList
      ? `${prompt}\n\nInput images (open each one with the Read tool before answering):\n${imageList}`
      : prompt;
    return await callClaude(fullPrompt, dir);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function callClaude(prompt, dir) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--allowedTools', 'Read', '--add-dir', dir];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const json = JSON.parse(out);
        if (json.is_error) return reject(new Error(`model error: ${json.result || json.subtype}`));
        resolve(String(json.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
