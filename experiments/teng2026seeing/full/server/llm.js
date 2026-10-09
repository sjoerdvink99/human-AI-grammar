// The single provider boundary. Every model step (model_1..model_4) goes through callModel().
// To swap providers, replace the body of callModel while keeping its signature.
import { spawn } from 'node:child_process';
import { z } from 'zod';

const DEFAULT_MODEL = process.env.MODEL || 'sonnet';
/** Separate configuration per model role in the design. */
export const MODEL_ROLES = {
  model_1: { name: 'instance segmentation model', model: process.env.MODEL_1 || DEFAULT_MODEL },
  model_2: { name: 'vision-language model', model: process.env.MODEL_2 || DEFAULT_MODEL },
  model_3: { name: 'multimodal embedding model', model: process.env.MODEL_3 || DEFAULT_MODEL },
  model_4: { name: 'multimodal (speech) model', model: process.env.MODEL_4 || DEFAULT_MODEL },
};
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * Call a model with a typed output.
 * @param {object} p
 * @param {keyof MODEL_ROLES} p.role
 * @param {string} p.system   operation-specific system prompt
 * @param {string} p.prompt   user prompt built from the preceding state only
 * @param {string[]} [p.images] absolute paths of images the model may read
 * @param {z.ZodType} p.schema output schema; output is validated, one retry on failure
 * @param {string} p.workdir  directory containing the images
 */
export async function callModel({ role, system, prompt, images = [], schema, workdir }) {
  const jsonSchema = z.toJSONSchema(schema, { target: 'draft-7' });
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const fullPrompt = (images.length
      ? `First use the Read tool to view these image file(s): ${images.join(', ')}\n\n` : '') +
      prompt + (attempt ? `\n\nYour previous answer was invalid (${lastErr?.message}). Follow the schema exactly.` : '');
    try {
      const raw = await runClaude({ model: MODEL_ROLES[role].model, system, prompt: fullPrompt, jsonSchema, useRead: images.length > 0, workdir });
      return schema.parse(raw);
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`${role} failed: ${lastErr?.message}`);
}

function runClaude({ model, system, prompt, jsonSchema, useRead, workdir }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json', '--model', model,
    '--system-prompt', system, '--json-schema', JSON.stringify(jsonSchema),
    '--no-session-persistence', '--strict-mcp-config',
    '--tools', useRead ? 'Read' : '', ...(useRead ? ['--allowedTools', 'Read'] : [])];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: workdir, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); child.kill(); fn(v); };
    const timer = setTimeout(() => finish(reject, new Error('model timeout')), TIMEOUT_MS);
    // The CLI can linger after printing its result, so resolve as soon as a full JSON document arrives.
    child.stdout.on('data', (d) => {
      out += d;
      let j;
      try { j = JSON.parse(out); } catch { return; }
      if (j.is_error) return finish(reject, new Error(String(j.result || 'model error')));
      let value = j.structured_output;
      if (value === undefined) {
        try { value = JSON.parse(String(j.result).replace(/^```(json)?|```$/g, '').trim()); }
        catch { return finish(reject, new Error('no structured output')); }
      }
      finish(resolve, value);
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish(reject, e));
    child.on('exit', (code) => finish(reject, new Error(`claude exited ${code}: ${err.slice(0, 300)}`)));
  });
}
