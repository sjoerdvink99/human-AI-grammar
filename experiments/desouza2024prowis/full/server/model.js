// Model provider (swappable). The design has NO model steps — every transformation is done by a
// human or by tool_1/tool_2/tool_3 — so nothing in the application calls this function. It is kept
// so that a future model step has exactly one place to go through.
//
// Implementation: the locally installed Claude Code CLI, `claude -p --output-format json`,
// started with the CLAUDECODE environment variable removed.
import { spawn } from 'node:child_process';

export async function callModel(prompt, { system = null, timeoutMs = 120000 } = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (system) args.push('--append-system-prompt', system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'model error'));
        resolve(parsed.result);
      } catch (e) { reject(new Error('could not parse claude JSON output')); }
    });
    child.stdin.end(prompt);
  });
}
