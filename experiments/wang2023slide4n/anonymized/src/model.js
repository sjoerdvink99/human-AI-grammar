// The single provider boundary for every [model ...] step.
// Swap the body of callModel to use another provider; callers only depend on its signature.
import { spawn } from 'node:child_process';
import { parseJsonReply } from '../public/lib/tools.js';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{role: string, system: string, prompt: string}} req
 * @returns {Promise<object>} parsed JSON object produced by the model
 */
export async function callModel({ role, system, prompt }) {
  if (process.env.MOCK_MODEL) return (await import('./mockModel.js')).mockModel(role, prompt);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--system-prompt', system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${role}: model timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${role}: claude exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`${role}: could not parse CLI output`); }
  if (envelope.is_error) throw new Error(`${role}: ${envelope.result || 'model error'}`);
  return parseJsonReply(envelope.result);
}
