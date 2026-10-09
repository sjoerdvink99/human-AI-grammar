// The single model-provider function. Every [model …] step in the design goes through
// callModel(). Swap the body of this file to change provider (e.g. the Anthropic API).
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt for this operation
 * @param {string} opts.prompt   user prompt (built only from the preceding state)
 * @param {object} opts.schema   JSON schema of the structured output
 * @param {{name:string, mime:string, base64:string}[]} [opts.images] raster images the model must look at
 * @param {string} [opts.model]  optional model alias
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ system, prompt, schema, images = [], model }) {
  if (process.env.MOCK_MODEL) {
    const { mockModel } = await import('./mock.js');
    return mockModel({ system, prompt, schema });
  }
  const workdir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let fullPrompt = prompt;
    const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
      '--system-prompt', system];
    if (images.length) {
      const files = [];
      for (const img of images) {
        const ext = img.mime.includes('png') ? 'png' : img.mime.includes('gif') ? 'gif' : img.mime.includes('webp') ? 'webp' : 'jpg';
        const file = path.join(workdir, `${img.name}.${ext}`);
        await writeFile(file, Buffer.from(img.base64, 'base64'));
        files.push(`${img.name}: ${file}`);
      }
      fullPrompt += `\n\nRaster images referenced above (open each with the Read tool before answering):\n${files.join('\n')}`;
      args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', workdir);
    } else {
      args.push('--tools', '');
    }
    if (model || process.env.CLAUDE_MODEL) args.push('--model', model || process.env.CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;
    const out = await run(CLAUDE_BIN, args, fullPrompt, { cwd: workdir, env });
    let parsed;
    try { parsed = JSON.parse(out); } catch { throw new Error('Model CLI returned non-JSON output: ' + out.slice(0, 300)); }
    if (parsed.is_error) throw new Error('Model error: ' + (parsed.result || parsed.subtype));
    let result = parsed.structured_output;
    if (!result && typeof parsed.result === 'string') {
      const m = parsed.result.match(/\{[\s\S]*\}/);
      if (m) result = JSON.parse(m[0]);
    }
    if (!result) throw new Error('Model returned no structured output');
    return result;
  } finally {
    rm(workdir, { recursive: true, force: true }).catch(() => {});
  }
}

function run(cmd, args, stdin, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(stdin);
  });
}
