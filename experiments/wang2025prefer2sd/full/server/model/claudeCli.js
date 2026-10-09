// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// Started with CLAUDECODE removed from the environment so it runs as a fresh, non-nested session.
import { spawn } from 'node:child_process';

const SYSTEM_PROMPT =
  'You are a model component inside a friend-recommendation analytics backend. ' +
  'You receive a task and data, and you reply with exactly one JSON object that follows the requested schema. ' +
  'No prose, no markdown fences, no explanations outside the JSON.';

export function extractJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model output');
  return JSON.parse(t.slice(start, end + 1));
}

export function callClaude(prompt, { timeoutMs = Number(process.env.CLAUDE_TIMEOUT_MS) || 240000 } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', SYSTEM_PROMPT];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`claude CLI timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude CLI exited ${code}: ${err.slice(0, 400) || out.slice(0, 400)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result}`));
        resolve(extractJson(envelope.result));
      } catch (e) {
        reject(new Error(`could not parse claude CLI output: ${e.message}`));
      }
    });
    child.stdin.end(prompt);
  });
}
