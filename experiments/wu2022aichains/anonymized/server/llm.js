// Single entry point for every model call. Swap providers via LLM_PROVIDER.
//   claude-cli (default): runs the local Claude Code CLI (`claude -p --output-format json`)
//   mock: deterministic fake used by tests
import { spawn } from 'node:child_process';
import os from 'node:os';

const PROVIDER = process.env.LLM_PROVIDER || 'claude-cli';
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 180000);

/**
 * Call the model with a system role and a user prompt, expecting JSON back.
 * @param {{system: string, prompt: string, role?: string}} req
 * @returns {Promise<any>} parsed JSON object produced by the model
 */
export async function callModel({ system, prompt, role = 'model' }) {
  const text = PROVIDER === 'mock' ? await mockProvider({ system, prompt, role }) : await claudeCli({ system, prompt });
  return parseJson(text);
}

function claudeCli({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    // Run from the temp dir so no project context (CLAUDE.md etc.) leaks into prompts.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(String(envelope.result || 'model error')));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error('Could not parse CLI output: ' + out.slice(0, 300)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates ```json fences and prose). */
export function parseJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Model did not return JSON: ' + text.slice(0, 200));
  return JSON.parse(body.slice(start, end + 1));
}

// ---- mock provider: returns plausible JSON for each step, keyed by the "STEP:" tag in the prompt
async function mockProvider({ prompt }) {
  const step = (prompt.match(/^STEP: (\w+)/m) || [])[1];
  const n = Math.max(1, (prompt.match(/^\s*\d+\. /gm) || []).length);
  const list = (p, k = 3) => Array.from({ length: k }, (_, i) => `${p} ${i + 1}`);
  const responses = {
    extractKeyPoints: { items: list('Key point') },
    generatePassages: { items: list('Passage', n) },
    generateAltPassages: { items: list('Alternative passage', n) },
    composeArticle: { text: 'Composed article.' },
    generateOutline: { items: list('Section') },
    generateSections: { items: list('Section text', n) },
    translatePassages: { items: list('Traducción', n) },
    generateIdeas: { items: list('Idea') },
    developIdeas: { items: list('Pitch', n) },
    explainCode: { text: 'The code adds two numbers.' },
    extractUnmet: { items: ['Handle non-numeric input'] },
    critiqueCode: { text: 'The function does not validate input.' },
    reviseCode: { code: 'function add(a, b) {\n  if (typeof a !== "number") throw new TypeError();\n  return a + b;\n}' },
    classifyMove: { label: 'argument' },
    suggestContinuations: { items: list('Next sentence') },
    classifyGenre: { label: 'academic' },
    suggestTitles: { items: list('Title') },
  };
  if (!responses[step]) throw new Error('mock: unknown step ' + step);
  return JSON.stringify(responses[step]);
}
