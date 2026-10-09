// The single swappable model provider. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
const { spawn } = require('child_process');

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.prompt   full prompt text
 * @param {string} [opts.cwd]    working dir; files referenced in the prompt live here
 * @param {boolean} [opts.allowRead] let the model open files (needed for images)
 * @returns {Promise<string>} the model's text result
 */
function callModel({ prompt, cwd, allowRead = false }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json', '--model', MODEL];
    if (allowRead) args.push('--allowedTools', 'Read');
    const child = spawn('claude', args, { cwd: cwd || process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(out);
        if (data.is_error) return reject(new Error(data.result || 'Model returned an error'));
        resolve(String(data.result || ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
  });
}

module.exports = { callModel };
