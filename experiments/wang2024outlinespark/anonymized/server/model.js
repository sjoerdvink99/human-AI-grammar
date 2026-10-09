// The single model-provider function. Every [model …] step in the design goes through
// callModel(). To swap providers, replace the body of runClaudeCli().
import { spawn } from 'node:child_process';

const MODEL = process.env.SYSTEMX_MODEL || ''; // empty → CLI default
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system   role/configuration for this model step
 * @param {string} opts.prompt   user content built only from the preceding state
 * @param {string[]} [opts.imageDirs] directories the model may Read images from (multimodal docs)
 * @param {(v:any)=>any} [opts.validate] throws on invalid output; returns the cleaned value
 * @returns {Promise<any>} parsed JSON
 */
export async function callModel({ system, prompt, imageDirs = [], validate = (v) => v }) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await runClaudeCli({
      system,
      prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr?.message}). Reply with valid JSON only.`,
      imageDirs,
    });
    try {
      return validate(parseJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model output invalid after retry: ${lastErr?.message}`);
}

export function parseJson(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch {}
  const start = t.search(/[[{]/);
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('no JSON found in model output');
}

function runClaudeCli({ system, prompt, imageDirs }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
    if (MODEL) args.push('--model', MODEL);
    if (imageDirs.length) {
      args.push('--tools', 'Read', '--allowedTools', 'Read');
      for (const d of imageDirs) args.push('--add-dir', d);
    } else {
      args.push('--tools', '');
    }
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(envelope.result ?? '');
      } catch (e) {
        reject(new Error(`could not parse CLI envelope: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Run async fn over items with limited concurrency. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}
