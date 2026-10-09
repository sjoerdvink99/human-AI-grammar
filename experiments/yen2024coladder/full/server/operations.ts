// One prompt per model operation in the design, each with validation of its output.
import { callModelJson, ModelError } from './model.ts';
import type {
  CompleteReq, CompleteRes, GenerateReq, GenerateRes, ListStepsReq, ListStepsRes, MatchReq, MatchRes,
  ModifyReq, ModifyRes, RecommendReq, RecommendRes, SegmentOut,
} from '../src/apiTypes.ts';

const CODE_MODEL = process.env.CODE_MODEL || undefined; // CLI default
const FAST_MODEL = process.env.FAST_MODEL || 'haiku';

const TREE_FORMAT = `The prompt tree is serialized one block per line as "[index] (depth d) text". Depth 0 blocks are top-level tasks; a block at depth d+1 directly below a block at depth d is one of its subtasks. Blocks may contain natural language and optional inline code syntax.`;

const PROGRAM_FORMAT = `The program is Python. It is divided into segments; each segment starts with a marker comment line "# @block <index>: <short label>" that links it to the prompt block with that index. Code belonging to a parent block comes before its children's segments.`;

function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ModelError('expected a JSON object');
  return raw as Record<string, unknown>;
}

function cleanCode(code: string): string {
  return code
    .replace(/^```(?:python)?\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .split('\n')
    .filter((l) => !/^\s*#\s*@block\b/.test(l))
    .join('\n')
    .replace(/\s+$/, '');
}

function validateSegments(raw: unknown, blockCount: number): SegmentOut[] {
  const segs = obj(raw).segments;
  if (!Array.isArray(segs)) throw new ModelError('"segments" must be an array');
  const seen = new Map<number, string>();
  for (const s of segs) {
    const o = obj(s);
    const block = Number(o.block);
    if (!Number.isInteger(block) || block < 1 || block > blockCount) throw new ModelError(`segment has invalid block index ${o.block}`);
    if (typeof o.code !== 'string') throw new ModelError(`segment ${block} has no code string`);
    seen.set(block, cleanCode(o.code));
  }
  return [...seen].map(([block, code]) => ({ block, code }));
}

// ── Process 1: [model generate]~  generation_prompt → code ──────────────────────
export async function generateCode(req: GenerateReq, signal?: AbortSignal): Promise<GenerateRes> {
  const system = `You are a code generator inside a programming environment where programmers write a hierarchical tree of natural-language prompt blocks. You write Python code that implements the tree, split into one code segment per block, so that each segment implements exactly what its block says. ${TREE_FORMAT}
Rules:
- Return code for every block index. A parent block whose work is fully done by its children may have a short segment (e.g. a function signature, setup, or a call) or an empty string.
- Concatenating segments in index order must give one runnable Python program. It runs in a browser (Pyodide): no input(), no network, no files unless created by the program. Use print() for results and matplotlib for plots (do not call plt.savefig).
- Do not include "# @block" marker lines; the system adds them.
Reply with only a JSON object: {"segments":[{"block":1,"code":"..."}, ...]}`;
  const prompt = `Prompt tree:\n${req.generationPrompt}\n\nWrite the code segments.`;
  const segments = await callModelJson({ system, prompt, model: CODE_MODEL, signal }, (r) => validateSegments(r, req.blockCount));
  return { segments };
}

// ── Processes 3, 4, 7: [model modify]~  prompt_tree + code → updated code ───────
export async function modifyCode(req: ModifyReq, signal?: AbortSignal): Promise<ModifyRes> {
  const system = `You update an existing Python program after the programmer changed its hierarchical prompt tree. ${TREE_FORMAT}
Flags after the depth mark what changed since the code was last generated: {new} = block added, {edited} = prompt text changed, {moved} = block moved in the hierarchy, {code edited by programmer} = the programmer edited this block's code by hand; keep that code unless its prompt also changed.
${PROGRAM_FORMAT}
Rules:
- Regenerate the segments of changed blocks, and also any other segment that must change so the whole program stays consistent (renamed variables, removed dependencies, reordered steps).
- Keep unaffected segments unchanged by omitting them from your reply.
- The program runs in a browser (Pyodide): no input(), no network. Use print() and matplotlib (no plt.savefig).
- Do not include "# @block" marker lines in the code you return.
Reply with only a JSON object: {"segments":[{"block":<index>,"code":"<full new segment code>"}, ...]} listing only segments that change.`;
  const deleted = req.deletedPrompts.length ? `\n\nBlocks deleted since the last generation (remove their code and its uses):\n${req.deletedPrompts.map((p) => `- ${p}`).join('\n')}` : '';
  const prompt = `Prompt tree:\n${req.generationPrompt}${deleted}\n\nCurrent program:\n${req.program}\n\nReturn the segments that must change.`;
  const segments = await callModelJson({ system, prompt, model: CODE_MODEL, signal }, (r) => validateSegments(r, req.blockCount));
  return { segments };
}

// ── Process 2: [model decompose]~  block code → step_mappings* ──────────────────
export async function listSteps(req: ListStepsReq, signal?: AbortSignal): Promise<ListStepsRes> {
  const lines = req.segment.split('\n');
  const numbered = lines.map((l, i) => `${String(i + 1).padStart(3)}| ${l}`).join('\n');
  const system = `You explain generated code as lower-level steps. Given one prompt block and the code segment that implements it, split the code into consecutive line ranges, each a meaningful subtask, and summarize each as a short imperative natural-language prompt (like a programmer would write as a sub-prompt, max 15 words). ${TREE_FORMAT}
Rules:
- Ranges use the line numbers shown, are in order, do not overlap, and together cover all non-blank lines.
- Use 2 to 7 steps (or 1 if the code is trivially one step).
Reply with only a JSON object: {"steps":[{"startLine":1,"endLine":4,"summary":"..."}, ...]}`;
  const prompt = `Prompt tree:\n${req.generationPrompt}\n\nBlock [${req.block}]: ${req.blockText}\n\nIts code segment (${lines.length} lines):\n${numbered}`;
  const steps = await callModelJson({ system, prompt, model: CODE_MODEL, signal }, (raw) => {
    const arr = obj(raw).steps;
    if (!Array.isArray(arr) || arr.length === 0) throw new ModelError('"steps" must be a non-empty array');
    const out = arr.map((s) => {
      const o = obj(s);
      const startLine = Number(o.startLine), endLine = Number(o.endLine);
      const summary = typeof o.summary === 'string' ? o.summary.trim() : '';
      if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine || endLine > lines.length)
        throw new ModelError(`invalid line range ${o.startLine}-${o.endLine}`);
      if (!summary) throw new ModelError('step without summary');
      return { startLine, endLine, summary };
    });
    out.sort((a, b) => a.startLine - b.startLine);
    for (let i = 1; i < out.length; i++) if (out[i].startLine <= out[i - 1].endLine) throw new ModelError('overlapping step ranges');
    return out;
  });
  return { steps };
}

// ── Process 3: [model generate]~  prompt_tree + code → completion ────────────────
export async function complete(req: CompleteReq, signal?: AbortSignal): Promise<CompleteRes> {
  const system = `You are an inline autocompletion engine for prompt blocks in a hierarchical prompt-to-code programming environment. ${TREE_FORMAT} ${PROGRAM_FORMAT}
Continue the text of the block being typed (marked ⟨CURSOR⟩) with a short continuation (a few words up to one clause) that fits the surrounding prompt tree; prefer existing variable names, functions and phrases from the program and other blocks.
Reply with only a JSON object {"text":"..."} where text is the complete block text: exactly the text typed so far, followed by your continuation.`;
  const prompt = `Prompt tree (block [${req.block}] is being typed):\n${req.generationPrompt}\n\nProgram:\n${req.program || '(no code yet)'}\n\nBlock [${req.block}] text so far: ${req.prefix}⟨CURSOR⟩`;
  return callModelJson({ system, prompt, model: FAST_MODEL, signal, timeoutMs: 60_000 }, (raw) => {
    const full = obj(raw).text;
    if (typeof full !== 'string') throw new ModelError('"text" must be a string');
    const clean = full.replace(/⟨CURSOR⟩/g, '').replace(/[\r\n]+/g, ' ');
    let completion: string;
    if (clean.startsWith(req.prefix)) completion = clean.slice(req.prefix.length);
    else if (clean.trimStart().toLowerCase().startsWith(req.prefix.trim().toLowerCase())) completion = clean.trimStart().slice(req.prefix.trim().length);
    else throw new ModelError('completion does not continue the typed text');
    if (/\s$/.test(req.prefix)) completion = completion.trimStart();
    return { completion: completion.slice(0, 160).trimEnd() };
  });
}

// ── Process 4: [model generate]~  prompt_tree + code → recommendations* ─────────
export async function recommend(req: RecommendReq, signal?: AbortSignal): Promise<RecommendRes> {
  const system = `You suggest what a programmer should do next in a hierarchical prompt-to-code programming environment. ${TREE_FORMAT} ${PROGRAM_FORMAT}
Suggest 3 to 5 possible next prompt blocks to follow block [${req.afterBlock}] (at the same level), each a concise imperative prompt (max 15 words), with a relevance score from 0 to 1. They should reflect your understanding of the overall task.
Reply with only a JSON object: {"recommendations":[{"text":"...","relevance":0.9}, ...]}`;
  const prompt = `Prompt tree:\n${req.generationPrompt}\n\nProgram:\n${req.program || '(no code yet)'}\n\nA new block was just added at [${req.afterBlock}]. Suggest next steps.`;
  return callModelJson({ system, prompt, model: FAST_MODEL, signal, timeoutMs: 90_000 }, (raw) => {
    const arr = obj(raw).recommendations;
    if (!Array.isArray(arr)) throw new ModelError('"recommendations" must be an array');
    const seen = new Set<string>();
    const recs = arr
      .map((r) => obj(r))
      .map((o) => ({ text: typeof o.text === 'string' ? o.text.trim() : '', relevance: Math.max(0, Math.min(1, Number(o.relevance) || 0)) }))
      .filter((r) => r.text && !seen.has(r.text.toLowerCase()) && seen.add(r.text.toLowerCase()));
    if (!recs.length) throw new ModelError('no recommendations');
    recs.sort((a, b) => b.relevance - a.relevance);
    return { recommendations: recs.slice(0, 5) };
  });
}

// ── Process 5: [model match]  prompt_tree + code + selected_phrase → correspondences* ─
export async function match(req: MatchReq, signal?: AbortSignal): Promise<MatchRes> {
  const system = `You find semantic correspondences in a hierarchical prompt-to-code programming environment. ${TREE_FORMAT} ${PROGRAM_FORMAT}
The programmer selected a phrase in one block. Segment the prompts of related blocks into phrases and find (a) phrases in any block that refer to the same concept, data, or variable, and (b) the code fragments that implement or use that concept.
Rules:
- "phrase" must be copied exactly from that block's text (a few words). "code" must be copied exactly from the program: one or more complete consecutive lines, without the marker line.
- Each correspondence links one phrase in one block to one code fragment, with a relevance score 0..1 to the selected phrase. Include the selected phrase itself.
- Return at most 10 correspondences, most relevant first.
Reply with only a JSON object: {"correspondences":[{"block":1,"phrase":"...","code":"...","score":0.9}, ...]}`;
  const prompt = `Prompt tree:\n${req.generationPrompt}\n\nProgram:\n${req.program}\n\nSelected phrase in block [${req.block}]: "${req.phrase}"`;
  return callModelJson({ system, prompt, model: FAST_MODEL, signal, timeoutMs: 90_000 }, (raw) => {
    const arr = obj(raw).correspondences;
    if (!Array.isArray(arr)) throw new ModelError('"correspondences" must be an array');
    const correspondences = arr.map((c) => {
      const o = obj(c);
      return {
        block: Number(o.block),
        phrase: typeof o.phrase === 'string' ? o.phrase : '',
        code: typeof o.code === 'string' ? o.code : '',
        score: Math.max(0, Math.min(1, Number(o.score) || 0)),
      };
    }).filter((c) => Number.isInteger(c.block) && (c.phrase || c.code));
    return { correspondences: correspondences.slice(0, 10) };
  });
}
