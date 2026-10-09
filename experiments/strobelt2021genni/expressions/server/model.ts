// Model layer. Every model step goes through callModel(); swap the provider here.
import { spawn } from 'node:child_process';
import { toCandidate } from '../shared/graph.ts';
import { Candidate, ConstraintGraph, END, OTHER, Row, Segment, START } from '../shared/types.ts';

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';

/** Provider-agnostic call: system + user prompt, JSON schema in, parsed object out. */
export async function callModel<T>(system: string, prompt: string, schema: object): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => { child.kill(); reject(new Error('model call timed out')); }, 180_000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${stderr || stdout}`.slice(0, 500)));
      else resolve(stdout);
    });
    child.stdin.end(prompt);
  });
  const envelope = JSON.parse(out);
  if (envelope.is_error) throw new Error(`model error: ${envelope.result}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  const text: string = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]) as T;
}

// ---------------------------------------------------------------------------

const segmentSchema = (vocab: string[]) => ({
  type: 'array',
  items: {
    type: 'object',
    properties: { text: { type: 'string' }, state: { type: 'string', enum: vocab } },
    required: ['text', 'state'],
  },
});

function describeRecord(input: Row): string {
  return Object.entries(input)
    .map(([k, v]) => `  ${k}: ${v === '' ? '(empty — do not mention)' : v}`)
    .join('\n');
}

function describeGraph(graph: ConstraintGraph): string {
  const next: Record<string, string[]> = {};
  for (const [a, b] of graph.edges) (next[a] ??= []).push(b);
  return Object.entries(next).map(([a, bs]) => `  ${a} -> ${bs.join(' | ')}`).join('\n');
}

const STATE_EXPLAINER = (vocab: string[]) =>
  `Text is written as a sequence of segments. Every segment has a "state" naming what it expresses: ` +
  `one of the record fields (${vocab.filter((v) => v !== OTHER).join(', ')}) when the segment verbalises that field's value, ` +
  `or "${OTHER}" for connective words and punctuation that express no field. ` +
  `Concatenating segment texts in order must give the full text, so include spaces and punctuation inside segments.`;

/**
 * [model_1 generate]~ — data-to-text generator.
 * Used by process 1 (generate from input), 3 (alternatives from a beam path prefix),
 * 5 (forecast over sampled inputs) and 6 (range inputs).
 */
export async function model1Generate(opts: {
  input: Row;
  vocab: string[];
  k: number;
  graph?: ConstraintGraph | null;
  prefix?: string[];
}): Promise<Candidate[]> {
  const { input, vocab, k, graph, prefix } = opts;
  const constrained = !!graph && graph.edges.length > 0;
  const system =
    'You are model_1, a data-to-text generator that verbalises one structured record as a fluent, faithful short description. ' +
    'Never state facts that are not in the record; omit empty fields. ' + STATE_EXPLAINER(vocab) +
    ' Reply only with the requested JSON.';
  const lines = [
    `Record:\n${describeRecord(input)}`,
    '',
    `Write ${k} different candidate descriptions (vary order of information, sentence structure and which fields are included), ranked best first.`,
  ];
  if (constrained) {
    lines.push(
      '',
      `HARD CONSTRAINT: the sequence of segment states (consecutive equal states count once) must be a path through this automaton from ${START} to ${END}; ` +
        `each line lists which states may follow:\n${describeGraph(graph!)}`,
      'Fields that are not on your chosen path must not be mentioned.',
    );
  }
  if (prefix && prefix.length) {
    lines.push('', `Every candidate must begin with segments whose states are, in order: ${prefix.join(', ')}; then continue differently from each other.`);
  }
  const schema = {
    type: 'object',
    properties: { candidates: { type: 'array', items: { type: 'object', properties: { segments: segmentSchema(vocab) }, required: ['segments'] } } },
    required: ['candidates'],
  };
  const run = async (extra: string) => {
    const res = await callModel<{ candidates: { segments: Segment[] }[] }>(system, lines.join('\n') + extra, schema);
    return (res.candidates ?? []).slice(0, k).map((c) => toCandidate(clean(c.segments, vocab), vocab, graph, prefix));
  };
  let cands = await run('');
  // Validation of generative output: retry once if any candidate violates the constraints.
  if (cands.some((c) => !c.valid)) {
    const bad = cands.filter((c) => !c.valid).flatMap((c) => c.problems);
    const retry = await run(`\n\nA previous attempt violated the constraints (${[...new Set(bad)].join('; ')}). Follow them exactly.`);
    const good = [...cands.filter((c) => c.valid), ...retry.filter((c) => c.valid)];
    const rest = [...retry, ...cands].filter((c) => !c.valid);
    cands = [...good, ...rest].slice(0, k);
  }
  return cands;
}

/** [model_2 assign] — segment a human-written text and label each segment with a state. */
export async function model2Assign(input: Row, text: string, vocab: string[]): Promise<Segment[]> {
  const system =
    'You are model_2, a segmenter and labeller for data-to-text alignment. ' + STATE_EXPLAINER(vocab) +
    ' Do not rewrite the text; only split it and label the pieces. Reply only with the requested JSON.';
  const prompt = `Record:\n${describeRecord(input)}\n\nText to segment and label:\n"""${text}"""`;
  const res = await callModel<{ segments: Segment[] }>(system, prompt, {
    type: 'object',
    properties: { segments: segmentSchema(vocab) },
    required: ['segments'],
  });
  const segs = clean(res.segments ?? [], vocab);
  // Enforce: concatenation equals the original text. If not, fall back to aligning text spans in order.
  if (segs.map((s) => s.text).join('') !== text) return realign(text, segs);
  return segs;
}

function clean(segs: Segment[], vocab: string[]): Segment[] {
  return segs
    .filter((s) => s && typeof s.text === 'string' && s.text.length > 0)
    .map((s) => ({ text: s.text, state: vocab.includes(s.state) ? s.state : OTHER }));
}

/** Map model segments back onto the exact original text; unmatched gaps become "other". */
function realign(text: string, segs: Segment[]): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const s of segs) {
    const needle = s.text.trim();
    if (!needle) continue;
    const at = text.indexOf(needle, pos);
    if (at < 0) continue;
    if (at > pos) out.push({ text: text.slice(pos, at), state: OTHER });
    out.push({ text: text.slice(at, at + needle.length), state: s.state });
    pos = at + needle.length;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), state: OTHER });
  // merge adjacent "other" segments
  return out.reduce<Segment[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (last && last.state === s.state && s.state === OTHER) last.text += s.text;
    else acc.push({ ...s });
    return acc;
  }, []);
}

