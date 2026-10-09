// Swappable model provider: one function for every model call.
// The current design contains NO [model ...] step (all steps are human or tool), so nothing in
// the application calls this yet. It exists so a model step can be added without new plumbing.
import { spawn } from 'node:child_process';

export async function callModel(prompt, { system, timeoutMs = 120000 } = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE; // the CLI refuses to start nested inside a Claude Code session otherwise
  const args = ['-p', prompt, '--output-format', 'json'];
  if (system) args.push('--append-system-prompt', system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'Model error'));
        resolve(parsed.result);
      } catch (e) {
        reject(new Error(`Could not parse model output: ${e.message}`));
      }
    });
  });
}
