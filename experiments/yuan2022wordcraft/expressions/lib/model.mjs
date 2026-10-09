// The single model-provider boundary. Every [model …] step goes through callModel().
// Swap providers by setting MODEL_PROVIDER (default: "claude-cli").
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system: string, prompt: string, schema: object}} req
 * @returns {Promise<object>} JSON matching `schema`
 */
export async function callModel(req) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  if (provider === 'claude-cli') return claudeCli(req);
  if (provider === 'mock') return mockProvider(req);
  throw new Error(`Unknown MODEL_PROVIDER: ${provider}`);
}

function claudeCli({ system, prompt, schema }) {
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env, stdio: ['ignore', 'pipe', 'pipe'], cwd: process.env.TMPDIR || '/tmp',
    });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result || parsed.subtype}`));
      if (parsed.structured_output) return resolve(parsed.structured_output);
      try { return resolve(JSON.parse(parsed.result)); } catch {
        return reject(new Error('Model output did not match the expected JSON'));
      }
    });
  });
}

// Deterministic provider for tests and offline demos.
function mockProvider({ schema }) {
  const props = schema.properties || {};
  const result = {};
  for (const [key, def] of Object.entries(props)) {
    if (def.type === 'array') {
      const count = def.minItems || 3;
      result[key] = Array.from({ length: count }, (_, i) => `mock ${key} ${i + 1}`);
    } else {
      result[key] = `mock ${key}`;
    }
  }
  return Promise.resolve(result);
}
