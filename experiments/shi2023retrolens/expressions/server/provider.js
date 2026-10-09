/**
 * The single model-provider seam.
 *
 * Every `[model …]` transformation in design.json goes through `callModel`.
 * Swap the body (or set MODEL_PROVIDER=mock) to use a different provider; nothing
 * else in the codebase knows how the model is reached.
 *
 * Default provider: the locally installed Claude Code CLI, invoked as
 *   claude -p <prompt> --output-format json
 * with CLAUDECODE removed from the environment so the CLI does not think it is
 * running inside another Claude Code session.
 */
import { execFile } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240000);

/**
 * @param {{ system?: string, prompt: string }} req
 * @returns {Promise<{ text: string, raw?: unknown }>}
 */
export async function callModel(req) {
  const provider = process.env.MODEL_PROVIDER ?? 'claude-cli';
  if (provider === 'mock') return mockProvider(req);
  return claudeCliProvider(req);
}

function childEnv() {
  const env = { ...process.env };
  // The CLI refuses / behaves differently when it believes it is nested.
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_SSE_PORT;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

async function claudeCliProvider({ system, prompt }) {
  const args = ['-p', prompt, '--output-format', 'json'];
  if (system) args.push('--append-system-prompt', system);

  const stdout = await new Promise((resolve, reject) => {
    execFile(
      process.env.CLAUDE_BIN ?? 'claude',
      args,
      { env: childEnv(), timeout: TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      (err, out, errOut) => {
        if (err) return reject(new Error(`claude CLI failed: ${err.message}\n${errOut}`));
        resolve(out);
      },
    );
  });

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    // Some CLI versions emit plain text; fall back to it.
    return { text: stdout };
  }
  const text =
    typeof parsed.result === 'string'
      ? parsed.result
      : typeof parsed.text === 'string'
        ? parsed.text
        : stdout;
  if (parsed.is_error) throw new Error(`model error: ${text}`);
  return { text, raw: parsed };
}

/** Deterministic stand-in used by tests and by MODEL_PROVIDER=mock. */
async function mockProvider({ prompt }) {
  const m = /"structure"\s*:\s*"([^"]+)"/.exec(prompt);
  const target = m ? m[1] : 'target';
  return {
    text: JSON.stringify({
      candidates: [
        {
          confidence: 0.72,
          rationale: 'mock candidate',
          nodes: [
            { id: 'n0', structure: target, role: 'target' },
            { id: 'n1', structure: 'MOCK-A', role: 'precursor' },
            { id: 'n2', structure: 'MOCK-B', role: 'precursor' },
          ],
          steps: [{ id: 's1', productId: 'n0', reactantIds: ['n1', 'n2'], label: 'mock step' }],
        },
      ],
    }),
  };
}

/** Pull the first JSON object/array out of a model response. */
export function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error('no JSON found in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < body.length; i++) {
    const ch = body[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return JSON.parse(body.slice(start, i + 1));
    }
  }
  throw new Error('unterminated JSON in model output');
}
