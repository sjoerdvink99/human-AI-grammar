// The single model-provider function. Every [model …] step in the design goes through callModel.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, change only this file.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.prompt   full prompt text
 * @param {object} [opts.schema] JSON schema; when given, the parsed structured object is returned
 * @param {string[]} [opts.images] absolute paths to PNG files the model must look at
 * @param {string} [opts.label]  short label for logs
 * @returns {Promise<any>} parsed object (schema) or text
 */
export async function callModel({ prompt, schema, images = [], label = 'model' }) {
  const args = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  let workDir = os.tmpdir();
  let fullPrompt = prompt;
  if (images.length) {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-img-'));
    const copied = images.map((p, i) => {
      const dst = path.join(workDir, `image_${i + 1}.png`);
      fs.copyFileSync(p, dst);
      return dst;
    });
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', workDir);
    fullPrompt += `\n\nUse the Read tool to look at these image files before answering:\n${copied.join('\n')}`;
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const out = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: workDir });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${label}: model call timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', d => (stdout += d));
    child.stderr.on('data', d => (stderr += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) return reject(new Error(`${label}: claude exited ${code}: ${stderr.slice(0, 500)}`));
      resolve(stdout);
    });
    child.stdin.end(fullPrompt);
  });
  let envelope;
  try { envelope = JSON.parse(out); } catch { throw new Error(`${label}: could not parse CLI output`); }
  if (envelope.is_error) throw new Error(`${label}: ${envelope.result || envelope.subtype}`);
  console.log(`[llm] ${label} ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (!schema) return String(envelope.result ?? '').trim();
  if (envelope.structured_output) return envelope.structured_output;
  return extractJson(envelope.result);
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('model returned no text');
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model output contained no JSON');
  return JSON.parse(body.slice(start));
}
