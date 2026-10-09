// The single swap point for generative model calls (model_1 in the design).
//
// No API key is available in this environment, so the provider shells out to the locally
// installed Claude Code CLI:  claude -p <prompt> --output-format json
// started with CLAUDECODE removed from the environment (otherwise the CLI refuses to
// run nested inside a Claude Code session).
//
// To swap providers, replace the body of callModel() only. Everything else in the server
// goes through it.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(HERE, 'cache');

export const PROVIDER = process.env.SYSTEMX_PROVIDER ?? 'claude-cli';

function childEnv() {
  const env = { ...process.env };
  // The CLI must not believe it is running inside another Claude Code session.
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_SSE_PORT;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

function runClaudeCli(prompt, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'claude',
      ['-p', '--output-format', 'json'],
      { env: childEnv(), timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && !stdout) {
          reject(new Error(`claude CLI failed: ${error.message} ${stderr ?? ''}`.trim()));
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          reject(new Error(`claude CLI returned non-JSON output: ${stdout.slice(0, 400)}`));
          return;
        }
        if (parsed.is_error) {
          reject(new Error(`claude CLI reported an error: ${String(parsed.result).slice(0, 400)}`));
          return;
        }
        resolve(String(parsed.result ?? ''));
      },
    );
    child.stdin.end(prompt);
  });
}

/**
 * Call the generative model with a single prompt and return its raw text.
 * `cacheKey` is optional; when given, the result is memoised on disk so repeated
 * pipeline runs do not re-pay for the same call.
 */
export async function callModel(prompt, { cacheKey, timeoutMs = 240000 } = {}) {
  const key = cacheKey
    ? `${cacheKey}-${createHash('sha256').update(prompt).digest('hex').slice(0, 16)}`
    : null;
  const file = key ? path.join(CACHE_DIR, `${key}.json`) : null;

  if (file) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8'));
      return cached.text;
    } catch {
      /* cache miss */
    }
  }

  const text = await runClaudeCli(prompt, { timeoutMs });

  if (file) {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify({ prompt, text }, null, 2));
  }
  return text;
}

/**
 * Call the model and parse its reply as JSON, retrying once with a repair instruction.
 * `validate(value)` must return the accepted value or throw with a readable message.
 */
export async function callModelJson(prompt, { cacheKey, validate, timeoutMs } = {}) {
  const ask = `${prompt}\n\nReply with JSON only. No prose, no markdown fences.`;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const text = await callModel(
      attempt === 0
        ? ask
        : `${ask}\n\nYour previous reply could not be used (${lastError}). Return only valid JSON of the requested shape.`,
      { cacheKey: attempt === 0 ? cacheKey : undefined, timeoutMs },
    );
    try {
      const value = JSON.parse(stripFences(text));
      return validate ? validate(value) : value;
    } catch (error) {
      lastError = error.message;
    }
  }
  throw new Error(`model_1 did not return usable JSON: ${lastError}`);
}

function stripFences(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/);
  const body = fenced ? fenced[1] : trimmed;
  const start = body.search(/[[{]/);
  if (start < 0) return body;
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return end > start ? body.slice(start, end + 1) : body.slice(start);
}
