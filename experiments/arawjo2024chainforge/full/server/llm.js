// All model steps go through callModel(). Swap PROVIDER to change backends.
import { spawn } from 'node:child_process';
import os from 'node:os';

export const MODELS = ['haiku', 'sonnet', 'opus'];
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT || 4);
const DEFAULT_SYSTEM = 'You are a helpful assistant. Answer the user directly.';

// --- tiny concurrency limiter so a large experiment does not spawn hundreds of processes
let active = 0;
const queue = [];
function limit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      fn().then(resolve, reject).finally(() => {
        active--;
        const next = queue.shift();
        if (next) next();
      });
    };
    if (active < MAX_CONCURRENT) run(); else queue.push(run);
  });
}

/** Render a chat history as a single prompt (the CLI provider takes one prompt per call). */
function renderMessages(messages) {
  if (messages.length === 1) return messages[0].content;
  const turns = messages.map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`).join('\n');
  return `The following is a conversation so far. Write the next assistant turn only, without tags.\n\n${turns}`;
}

/** Claude Code CLI provider. */
function claudeCli({ model, system, messages }) {
  const prompt = renderMessages(messages);
  const args = [
    '-p', '--output-format', 'json',
    '--model', MODELS.includes(model) ? model : 'haiku',
    '--system-prompt', system && system.trim() ? system : DEFAULT_SYSTEM,
    '--tools', '',
    '--strict-mcp-config',
    '--no-session-persistence',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, 180000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const json = JSON.parse(out);
        if (json.is_error) return reject(new Error(String(json.result || 'model error')));
        resolve({ text: String(json.result ?? ''), usage: json.usage, cost: json.total_cost_usd });
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

const PROVIDERS = { 'claude-cli': claudeCli };
const PROVIDER = process.env.PROVIDER || 'claude-cli';

/**
 * The single provider-agnostic entry point for every model step.
 * @param {{model:string, system?:string, temperature?:number, messages:{role:'user'|'assistant',content:string}[]}} req
 */
export function callModel(req) {
  const provider = PROVIDERS[PROVIDER];
  if (!provider) throw new Error(`Unknown provider ${PROVIDER}`);
  // Note: the claude CLI provider does not expose temperature; it is accepted and ignored.
  return limit(() => provider(req));
}

// ---------------------------------------------------------------- model_1: generate
/** [model_1 generate]~ : prompt request (with optional chat history) -> response text */
export async function generate({ model, system, temperature, prompt, history = [] }) {
  const messages = [...history, { role: 'user', content: prompt }];
  const { text } = await callModel({ model, system, temperature, messages });
  return text;
}

// ---------------------------------------------------------------- model_2: evaluate (score)
const NUM_RE = /-?\d+(?:\.\d+)?/;
export function buildScoringPrompt(criteria, response) {
  return [
    'You are grading a response produced by a language model.',
    '',
    'Scoring criteria:',
    criteria,
    '',
    'Response to grade:',
    '<response>',
    response,
    '</response>',
    '',
    'Reply with a single number only (the score). No words, no explanation.',
  ].join('\n');
}
/** [model_2 evaluate] : scoring request -> numeric score (validated) */
export async function scoreResponse({ model, system, criteria, response }) {
  const raw = await callModel({
    model,
    system: system || 'You are a strict, consistent evaluator. You output only a number.',
    messages: [{ role: 'user', content: buildScoringPrompt(criteria, response) }],
  }).then((r) => r.text.trim());
  const m = raw.match(NUM_RE);
  const score = m ? Number(m[0]) : null;
  return { score: Number.isFinite(score) ? score : null, raw };
}

// ---------------------------------------------------------------- model_2: extract
export function buildExtractionPrompt(instruction, response) {
  return [
    'Extract information from the text below according to the instruction.',
    '',
    'Instruction:',
    instruction,
    '',
    'Text:',
    '<text>',
    response,
    '</text>',
  ].join('\n');
}
/** Strict numeric format check — the user refines the prompt until this passes. */
export function parseExtracted(raw) {
  const s = raw.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/,/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
/** [model_2 extract] : extraction request -> numeric value (or null when the format is wrong) */
export async function extractValue({ model, system, instruction, response }) {
  const raw = await callModel({
    model,
    system: system || 'You extract values from text precisely.',
    messages: [{ role: 'user', content: buildExtractionPrompt(instruction, response) }],
  }).then((r) => r.text.trim());
  return { value: parseExtracted(raw), raw };
}
