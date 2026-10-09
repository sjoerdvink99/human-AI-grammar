// The single swappable model boundary. Every [model …] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (no API key needed).
import { spawn } from 'node:child_process';

const PROVIDER = process.env.MODEL_PROVIDER || 'claude-cli';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{prompt: string, schema: object, system?: string}} req
 * @returns {Promise<object>} JSON matching `schema` (still validated by the caller)
 */
export async function callModel({ prompt, schema, system }) {
  if (PROVIDER === 'claude-cli') return callClaudeCli({ prompt, schema, system });
  throw new Error(`Unknown MODEL_PROVIDER: ${PROVIDER}`);
}

function callClaudeCli({ prompt, schema, system }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // allow launching the CLI from inside a Claude Code session
    const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--tools', ''];
    if (system) args.push('--append-system-prompt', system);
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let envelope;
      try {
        envelope = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result || envelope.subtype}`));
      if (envelope.structured_output) return resolve(envelope.structured_output);
      try {
        const text = String(envelope.result || '');
        resolve(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
      } catch {
        reject(new Error('Model did not return JSON'));
      }
    });
    child.stdin.end(prompt); // prompt via stdin avoids argv length limits
  });
}
