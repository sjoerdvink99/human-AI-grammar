// The design's [model modify]~ steps. Every model call goes through callModel(), so the provider
// can be swapped in one place (set MODEL_PROVIDER, or add an entry to `providers`).
import { spawn } from 'node:child_process';
import type { Brush } from '../shared/types';
import { parseTags, stripTags } from '../shared/tools';

export interface ModelRequest {
  system: string;
  prompt: string;
}
type Provider = (req: ModelRequest) => Promise<string>;

/** Local Claude Code CLI: `claude -p --output-format json`, CLAUDECODE removed from the env. */
const claudeCli: Provider = ({ system, prompt }) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json', '--system-prompt', system, '--tools', ''];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
  });

/** Deterministic stand-in used by tests (MODEL_PROVIDER=echo): returns the input sentences. */
const echo: Provider = async ({ prompt }) => {
  const m = prompt.match(/<sentences>\n([\s\S]*?)\n<\/sentences>/);
  const lines = (m?.[1] ?? '').split('\n').map((l) => l.replace(/^\d+\.\s*/, ''));
  return prompt.includes('JSON array') ? JSON.stringify(lines) : lines.join(' ');
};

const providers: Record<string, Provider> = { 'claude-cli': claudeCli, echo };

export function callModel(req: ModelRequest): Promise<string> {
  const name = process.env.MODEL_PROVIDER || 'claude-cli';
  const provider = providers[name];
  if (!provider) throw new Error(`unknown MODEL_PROVIDER ${name}`);
  return provider(req);
}

const TAG_RULE =
  'Each input sentence ends with a tag like ⟦f3:trend@...⟧. Copy every tag verbatim, unchanged, ' +
  'directly after the sentence that expresses that fact. Never invent, edit or drop tags. ' +
  'Use only the numbers in the sentences; do not add facts that are not given.';

/**
 * Process 1, [model modify]~ : (r3 + r8*) -> r9.
 * Rewrites the template sentences about the selected region into one fluent caption.
 */
export async function modifyCaption(brushText: string, _brush: Brush, sentences: string[]): Promise<string> {
  const system =
    'You write concise, accurate chart annotations for a data visualization. ' + TAG_RULE +
    ' Reply with the caption text only: no preamble, no markdown, no quotes.';
  const prompt =
    `The reader selected this region of the chart: ${brushText}.\n` +
    'Rewrite the following facts about that region into a short, fluent caption. Write exactly one ' +
    'sentence per fact, in the given order, each followed by its tag; use connectives and varied wording ' +
    'so the sentences read as one coherent paragraph.\n' +
    `<sentences>\n${sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n</sentences>`;

  const wanted = new Set(sentences.flatMap((s) => parseTags(s).map((t) => t.id)));
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = (await callModel({ system, prompt })).trim();
    const got = new Set(parseTags(out).map((t) => t.id));
    // Validation: every tag must survive and no unknown tag may appear.
    const ok = out.length > 0 && [...wanted].every((id) => got.has(id)) && [...got].every((id) => wanted.has(id));
    if (ok) return out;
  }
  // Fallback: the unmodified template sentences, so the pipeline can still compose annotations.
  return sentences.join(' ');
}

/**
 * Process 2, [model modify]~ : r14* -> r15*.
 * Rewrites each template sentence about a related segment into a short annotation.
 */
export async function modifySuggestions(sentences: string[]): Promise<string[]> {
  const system =
    'You write short chart annotations (at most 20 words each). ' + TAG_RULE +
    ' Reply with a JSON array of strings only, one per input sentence, in the same order.';
  const prompt =
    'Rewrite each sentence as a short, engaging chart annotation. Return a JSON array with exactly ' +
    `${sentences.length} strings.\n<sentences>\n${sentences.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n</sentences>`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel({ system, prompt });
    const json = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1);
    try {
      const arr = JSON.parse(json);
      if (
        Array.isArray(arr) && arr.length === sentences.length &&
        arr.every((t, i) => typeof t === 'string' && parseTags(t)[0]?.id === parseTags(sentences[i])[0]?.id && stripTags(t).length > 0)
      ) return arr;
    } catch { /* retry */ }
  }
  return sentences;
}
