// Model steps of System X. Every model call goes through callModel(), the
// single provider boundary; swap its body to use a different provider.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Provider boundary. Takes a system prompt and a user prompt, and returns the
 * model's text. Current implementation: the local Claude Code CLI in print mode.
 */
export function callModel(system, user) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--system-prompt', system, '--tools', '', '--no-session-persistence'];
    if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
    const child = spawn(CLAUDE_BIN, args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(user);
  });
}

// One system prompt per model operation in the design.
const NO_CHAT = 'Output only the requested content: no preamble, no explanations, no markdown code fences.';

export const OPERATIONS = {
  // Process 1: [model generate]~ text_instruction_1 -> text_1
  generate_text:
    'You write documents on request. If the document type is prose, write well-structured plain text (no markdown headings unless asked). If it is source code, write only the code. ' + NO_CHAT,
  // Process 2: [model modify]~ localized_prompt_1 -> replacement_1
  modify_text_local:
    'You rewrite one marked passage of a document according to an instruction. Keep the passage consistent with the surrounding text and return only the new passage. ' + NO_CHAT,
  // Process 3: [model modify]~ referential_prompt_1 -> text_3
  modify_text_referential:
    'You edit documents. The instruction refers to passages marked with numbered delimiters. Apply the instruction to those passages and return the complete document with every delimiter removed. ' + NO_CHAT,
  // Process 4: [model modify]~ text_3 + global_instruction_1 -> text_4
  modify_text_global:
    'You rewrite an entire document according to an instruction that applies to all of it. Return the complete rewritten document. ' + NO_CHAT,
  // Process 6: [model generate]~ image_instruction_1 -> svg_1
  generate_svg:
    'You draw images as SVG code. Return one complete <svg> element with xmlns and viewBox="0 0 400 400". Use simple, separate shapes (rect, circle, ellipse, line, polyline, polygon, path, text, g) and give each meaningful shape a short descriptive id (e.g. "sun", "house-roof"). No scripts, no external images, no foreignObject. ' + NO_CHAT,
  // Processes 7, 8, 9: [model modify]~ svg + prompt -> svg'
  modify_svg:
    'You edit SVG code. Apply the instruction to the referenced elements or coordinates, keep the ids of existing elements unchanged, give new shapes short descriptive ids, and leave unrelated elements untouched. Return the complete updated <svg> element. No scripts, no foreignObject. ' + NO_CHAT,
};

export async function runOperation(op, prompt) {
  const system = OPERATIONS[op];
  if (!system) throw new Error(`Unknown operation: ${op}`);
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Empty prompt');
  return callModel(system, prompt);
}
