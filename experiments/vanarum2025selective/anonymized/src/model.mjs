// The single model-provider boundary. Every model step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p`).
// Swap with MODEL_PROVIDER=mock (deterministic, for tests/offline) or replace
// the `providers` entry with an API client.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

function claudeCli({ system, prompt, schema }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '',
      '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.env.TMPDIR || '/tmp' });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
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
      // Fallback: extract a JSON object from the text result.
      const m = String(parsed.result || '').match(/\{[\s\S]*\}/);
      if (!m) return reject(new Error('Model did not return JSON'));
      try { resolve(JSON.parse(m[0])); } catch { reject(new Error('Model returned malformed JSON')); }
    });
    child.stdin.end(prompt);
  });
}

// Deterministic stand-in used by the tests. Answers based on the schema's
// required keys so it fits every operation.
function mock({ schema, prompt }) {
  const fill = (s, key) => {
    if (s.type === 'array') return Array.from({ length: s.minItems || 3 }, (_, i) => fill(s.items, `${key}${i + 1}`));
    if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, fill(v, k)]));
    return `Mock ${key} (from ${prompt.length} chars of input).`;
  };
  return Promise.resolve(fill(schema, 'item'));
}

const providers = { claude: claudeCli, mock };

export async function callModel({ system, prompt, schema }) {
  const name = process.env.MODEL_PROVIDER || 'claude';
  const provider = providers[name];
  if (!provider) throw new Error(`Unknown MODEL_PROVIDER ${name}`);
  return provider({ system, prompt, schema });
}
