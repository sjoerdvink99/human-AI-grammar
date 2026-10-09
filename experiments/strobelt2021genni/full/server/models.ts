// model_1 (decoder / generator) and model_2 (inference network that assigns states).
// Each is a typed function over callModel(); outputs are validated in code.

import { callModel } from './llm.ts';
import type { Row } from '../shared/dataset.ts';
import { accepts, collapse, enumeratePaths, graphToRegex, isUnconstrained, type ConstraintGraph } from '../shared/constraints.ts';
import { ASSIGN_SCHEMA, BATCH_SCHEMA, SEGMENTS_SCHEMA, assignPrompt, batchPrompt, generatePrompt, type Constraint } from '../shared/prompts.ts';
import { STATE_IDS, type StateId } from '../shared/states.ts';
import { words, type BeamPath, type Generation, type Segment } from '../shared/types.ts';

const MODEL_1 = { model: process.env.MODEL_1 ?? 'sonnet' };
const MODEL_2 = { model: process.env.MODEL_2 ?? 'haiku' };

export function constraintOf(graph: ConstraintGraph | null): Constraint | null {
  if (!graph || isUnconstrained(graph)) return null;
  const regex = graphToRegex(graph);
  if (regex === null) throw new Error('The constraint graph allows no sequence (no path from START to END).');
  return { regex, paths: enumeratePaths(graph) };
}

function validate(input: Row, raw: Segment[], graph: ConstraintGraph | null, cont?: BeamPath, attempts = 1): Generation {
  const issues: string[] = [];
  const segments = (raw ?? [])
    .map((s) => ({ text: String(s.text ?? '').trim(), state: Number(s.state) }))
    .filter((s) => s.text.length > 0);
  if (segments.length === 0) issues.push('empty output');
  const bad = segments.filter((s) => !STATE_IDS.includes(s.state));
  if (bad.length) issues.push(`unknown control states: ${bad.map((s) => s.state).join(', ')}`);
  const states = collapse(segments.map((s) => s.state));
  if (graph && !accepts(graph, states)) issues.push(`state sequence ${states.join(' ')} violates the constraint graph`);
  if (cont) {
    const pre = cont.prefix.map((s) => s.text).join(' ');
    const got = segments.slice(0, cont.prefix.length).map((s) => s.text).join(' ');
    if (pre !== got) issues.push('did not keep the chosen prefix');
    else if (segments[cont.prefix.length]?.state !== cont.state) issues.push(`branch does not continue with state ${cont.state}`);
  }
  return { input, segments, states, valid: issues.length === 0, issues, attempts };
}

const feedbackFor = (g: Generation) =>
  `\n\nYour previous attempt was rejected: ${g.issues.join('; ')}. Fix this.`;

/** [model_1 generate]~ for one record; free (graph=null) or constrained; optionally along a beam path. */
export async function model1Generate(input: Row, graph: ConstraintGraph | null, cont?: BeamPath): Promise<Generation> {
  const c = constraintOf(graph);
  const prompt = generatePrompt(input, c, cont);
  const g = graph && c ? graph : null;
  let res = validate(input, (await callModel<{ segments: Segment[] }>(prompt, { ...MODEL_1, schema: SEGMENTS_SCHEMA })).segments, g, cont, 1);
  if (!res.valid) {
    const retry = await callModel<{ segments: Segment[] }>(prompt + feedbackFor(res), { ...MODEL_1, schema: SEGMENTS_SCHEMA });
    res = validate(input, retry.segments, g, cont, 2);
  }
  if (cont && !res.issues.includes('did not keep the chosen prefix')) {
    // keep the prefix exactly as the user saw it
    res.segments.splice(0, cont.prefix.length, ...cont.prefix);
  }
  return res;
}

/** [model_1 generate]~ for a collection of records under the constraint graph (one call, then retries for failures). */
export async function model1GenerateBatch(inputs: Row[], graph: ConstraintGraph | null): Promise<Generation[]> {
  const c = constraintOf(graph);
  const g = c ? graph : null;
  type Out = { outputs: { index: number; segments: Segment[] }[] };
  const first = await callModel<Out>(batchPrompt(inputs, c), { ...MODEL_1, schema: BATCH_SCHEMA });
  const results: Generation[] = inputs.map((input, i) =>
    validate(input, first.outputs.find((o) => o.index === i)?.segments ?? [], g, undefined, 1),
  );
  const failed = results.map((r, i) => [r, i] as const).filter(([r]) => !r.valid);
  if (failed.length) {
    const sub = failed.map(([, i]) => inputs[i]);
    const notes = failed.map(([r], j) => `#${j}: ${r.issues.join('; ')}`).join('\n');
    const retry = await callModel<Out>(
      batchPrompt(sub, c) + `\n\nA previous attempt for these records was rejected:\n${notes}\nFix these problems.`,
      { ...MODEL_1, schema: BATCH_SCHEMA },
    );
    failed.forEach(([, i], j) => {
      results[i] = validate(inputs[i], retry.outputs.find((o) => o.index === j)?.segments ?? [], g, undefined, 2);
    });
  }
  return results;
}

/** [model_2 assign]: control state for every word of the user's description. */
export async function model2Assign(input: Row, text: string): Promise<{ tokens: string[]; states: StateId[] }> {
  const tokens = words(text);
  if (tokens.length === 0) throw new Error('The description is empty.');
  let prompt = assignPrompt(input, tokens);
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ states: number[] }>(prompt, { ...MODEL_2, schema: ASSIGN_SCHEMA });
    const states = (out.states ?? []).map(Number);
    const unknown = states.filter((s) => !STATE_IDS.includes(s));
    if (states.length === tokens.length && unknown.length === 0) return { tokens, states };
    prompt += `\n\nRejected: you returned ${states.length} states (need ${tokens.length})${unknown.length ? ` and unknown ids ${unknown.join(',')}` : ''}.`;
  }
  throw new Error('model_2 did not return one valid state per word.');
}
