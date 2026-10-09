// The single model-provider boundary. Every model step in the design goes through callModel().
// Swap this implementation to use a different provider (e.g. the Anthropic API) without touching the rest.
import { spawn } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system      system prompt for this model role
 * @param {string} opts.prompt      user prompt (built only from the representations in the preceding state)
 * @param {object} opts.schema      JSON schema for structured output
 * @param {string} [opts.model]     model alias (haiku | sonnet | opus)
 * @param {string[]} [opts.imagePaths] local image files the model may look at
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ system, prompt, schema, model = 'sonnet', imagePaths = [] }) {
  if (process.env.MOCK_MODEL) return mockModel({ prompt, schema });
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--no-session-persistence',
    '--model', model,
    '--system-prompt', system,
  ];
  let fullPrompt = prompt;
  if (imagePaths.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read');
    fullPrompt += `\n\nUse the Read tool to look at these image files before answering:\n${imagePaths.join('\n')}`;
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, DEFAULT_TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });

  let parsed;
  try { parsed = JSON.parse(stdout); } catch { throw new Error('Could not parse CLI output'); }
  if (parsed.is_error) throw new Error(`Model error: ${String(parsed.result).slice(0, 300)}`);
  if (parsed.structured_output) return parsed.structured_output;
  try { return JSON.parse(parsed.result); } catch { throw new Error('Model returned no structured output'); }
}

// Deterministic stand-in used by tests (MOCK_MODEL=1). Fills the schema with plausible values.
function mockModel({ prompt, schema }) {
  const n = Number((prompt.match(/COUNT=(\d+)/) || [])[1] || 1);
  const props = schema.properties || {};
  if (props.descriptions) {
    return { descriptions: Array.from({ length: n }, (_, i) => `A red lighthouse on a cliff at dusk, variant ${i + 1}, with a glowing lamp.`) };
  }
  if (props.keywords) {
    return { keywords: Array.from({ length: n }, () => ['red lighthouse', 'cliff', 'dusk', 'not-in-text']) };
  }
  if (props.svg) {
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 384"><rect width="512" height="384" fill="#234"/><circle cx="256" cy="150" r="60" fill="#fc6" onclick="x()"/><script>alert(1)</script></svg>' };
  }
  if (props.caption) return { caption: 'A photo of a stone tower near the sea.' };
  return {};
}
