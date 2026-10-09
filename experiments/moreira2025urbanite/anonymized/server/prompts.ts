// One function (and one prompt) per model operation in the design.
// Each prompt is built only from the representations in the state preceding that operation.
import { z } from 'zod';
import { callModel } from './model.ts';
import type { CandidateStep, DecomposeOutput, Edge, Spec, SpecVerdict, StepNode, TableResult } from '../shared/types.ts';

const graphText = (g: { nodes: StepNode[]; edges: Edge[]; columns?: string[] }) =>
  [
    g.columns?.length ? `Dataset table \`data\` columns: ${g.columns.join(', ')}` : '',
    'Steps:',
    ...g.nodes.map((n) => {
      const deps = g.edges.filter((e) => e.to === n.id).map((e) => e.from);
      return `- ${n.id}: ${n.title}${deps.length ? ` (after ${deps.join(', ')})` : ''}`;
    }),
  ].filter(Boolean).join('\n');

const tableText = (t: TableResult, max = 15) =>
  [t.columns.join(' | '), ...t.rows.slice(0, max).map((r) => r.map((v) => (v === null ? 'NULL' : String(v))).join(' | ')), t.rows.length > max ? `… (${t.rows.length} rows total)` : ''].join('\n');

const nonEmpty = z.string().trim().min(1);

// P1 — [model expand]~ : r1 → r2
export async function expandGoal(r1: string): Promise<string> {
  const out = await callModel(
    `A user wrote this data-analysis request (it may end with the dataset schema):\n"""${r1}"""\n\n` +
      'Expand it into an explicit analysis goal of 3–6 sentences: what question is answered, which columns are involved, ' +
      'which filters, groupings and measures are needed, and what the final output should look like. ' +
      'Use only column names that appear in the request. Do not invent data. ' +
        'If the request lists the dataset columns, end the goal with a final line "Columns available: " followed by all of them, comma-separated, exactly as given.\n' +
      'Return JSON: {"goal": string}',
    z.object({ goal: nonEmpty }),
  );
  return out.goal;
}

const SpecSchema = z.object({
  objective: nonEmpty,
  dataset_columns: z.array(z.string()),
  referenced_columns: z.array(z.string()),
  operations: z.array(z.string()),
  expected_output: z.string(),
  open_questions: z.array(z.string()),
});

// P1 — [model translate]~ : r2 → r3
export async function translateSpec(r2: string): Promise<Spec> {
  return callModel(
    `Analysis goal:\n"""${r2}"""\n\nTranslate the goal into a structured specification. JSON fields:\n` +
      '- objective: one sentence\n- dataset_columns: every column listed in the goal\'s "Columns available" line (exact names), else []\n' +
      '- referenced_columns: columns the analysis uses (exact names)\n- operations: ordered list of data operations (filter, group, aggregate, join, sort, compute…), each a short phrase\n' +
      '- expected_output: the shape of the final result\n- open_questions: genuine ambiguities that block the analysis ([] if none)\n' +
      'Return only the JSON object.',
    SpecSchema,
  );
}

const DecomposeSchema = z.object({
  steps: z
    .array(z.object({ id: z.string().regex(/^[a-z][a-z0-9_]*$/), title: nonEmpty, instruction: nonEmpty, depends_on: z.array(z.string()) }))
    .min(2)
    .max(12),
});

// P1 — [model decompose]~ : r2 + r3 + r4 → r5 + r6*
export async function decomposeGoal(r2: string, r3: Spec, r4: SpecVerdict): Promise<DecomposeOutput> {
  const out = await callModel(
    `Analysis goal:\n"""${r2}"""\n\nSpecification:\n${JSON.stringify(r3, null, 2)}\n\n` +
      `Automatic check of the specification: ${r4.value}${r4.reasons.length ? ` — ${r4.reasons.join('; ')}` : ''}\n\n` +
      'Decompose the analysis into a workflow of 3–8 steps. Each step must be small enough to be one SQLite SELECT query over table `data` ' +
      '(later steps may recompute earlier ones with CTEs). If the check found problems, include steps that resolve them sensibly (e.g. a step to inspect a column) — ' +
      'you may also propose optional alternative steps; the user will choose which to keep.\n' +
      'JSON: {"steps":[{"id":"snake_case_id","title":"short title","instruction":"1–3 sentence natural-language instruction for this step","depends_on":["ids of earlier steps"]}]}',
    DecomposeSchema,
  );
  // Enforce graph validity: unique ids, dependencies only on earlier steps.
  const seen = new Set<string>();
  const steps = out.steps.filter((s) => !seen.has(s.id) && seen.add(s.id));
  const earlier = new Set<string>();
  for (const s of steps) {
    s.depends_on = s.depends_on.filter((d) => earlier.has(d));
    earlier.add(s.id);
  }
  return { steps };
}

// P2 — [model translate]~ : r10 + r11 + r12 → r13*
export async function describePipeline(nodes: { id: string; sql: string }[], edges: Edge[], output: TableResult): Promise<Record<string, string>> {
  const ids = nodes.map((n) => n.id);
  const out = await callModel(
    'A user built a SQL pipeline over a table `data`. Each node is a SQL view; a node may read from earlier nodes by name.\n' +
      `Edges: ${edges.map((e) => `${e.from} -> ${e.to}`).join(', ') || '(none)'}\n\n` +
      nodes.map((n) => `Node ${n.id}:\n${n.sql}`).join('\n\n') +
      `\n\nOutput of the final node:\n${tableText(output)}\n\n` +
      'For every node, write a one- or two-sentence natural-language instruction that would produce it (what it does, not how SQL works). ' +
      `JSON: {"descriptions": {${ids.map((i) => `"${i}": string`).join(', ')}}}`,
    z.object({ descriptions: z.record(z.string(), z.string()) }),
  );
  const missing = ids.filter((i) => !out.descriptions[i]);
  if (missing.length) throw new Error(`Model did not describe nodes: ${missing.join(', ')}`);
  return Object.fromEntries(ids.map((i) => [i, out.descriptions[i]]));
}

// P2 — [model compose]~ : r10 + r13* → r14
export async function summarizePipeline(nodes: { id: string }[], edges: Edge[], descriptions: Record<string, string>): Promise<string> {
  const out = await callModel(
    `A data pipeline has these steps (edges: ${edges.map((e) => `${e.from} -> ${e.to}`).join(', ') || 'none'}):\n` +
      nodes.map((n) => `- ${n.id}: ${descriptions[n.id] ?? ''}`).join('\n') +
      '\n\nCompose the overall analysis goal this pipeline serves, written as the request an analyst would have made (2–4 sentences). JSON: {"goal": string}',
    z.object({ goal: nonEmpty }),
  );
  return out.goal;
}

const SqlSchema = z.object({ sql: nonEmpty });
function checkSelect(sql: string): string {
  const s = sql.trim().replace(/;\s*$/, '');
  const body = s.replace(/^(\s*(--[^\n]*\n?|\/\*[\s\S]*?\*\/))*/, '').trim();
  if (!/^(with|select)\b/i.test(body)) throw new Error('Generated code must be a single SELECT (or WITH … SELECT) statement');
  return s;
}

// P3 — [model generate]~ : r8 + r15 → r16
export async function generateCode(graph: { nodes: StepNode[]; edges: Edge[]; columns: string[] }, stepTitle: string, r15: string): Promise<string> {
  const out = await callModel(
    `Workflow:\n${graphText(graph)}\n\nWrite SQLite code for the step "${stepTitle}":\n"""${r15}"""\n\n` +
      'Rules: one SELECT statement (CTEs allowed) over table `data`; if the step depends on earlier steps, recompute what it needs with CTEs; ' +
      'use only the listed columns, quote names with double quotes when needed; put literal thresholds/filters as plain literals; add a short -- comment line at the top. ' +
      'JSON: {"sql": string}',
    SqlSchema,
  );
  return checkSelect(out.sql);
}

// P4 — [model generate]~ : r8 + r6* + r17 → r18*
export async function candidateSteps(
  graph: { nodes: StepNode[]; edges: Edge[]; columns: string[] },
  r6: Record<string, string>,
  r17: string,
): Promise<CandidateStep[]> {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const out = await callModel(
    `Workflow:\n${graphText(graph)}\n\nStep instructions:\n${graph.nodes.map((n) => `- ${n.id}: ${r6[n.id] ?? ''}`).join('\n')}\n\n` +
      `The user wants to add a step: """${r17}"""\n\nPropose 3 alternative candidate steps that satisfy this, differing in approach. ` +
      'depends_on lists existing step ids the new step comes after. ' +
      'JSON: {"candidates":[{"title":string,"instruction":string,"depends_on":[string],"rationale":"why this variant"}]}',
    z.object({ candidates: z.array(z.object({ title: nonEmpty, instruction: nonEmpty, depends_on: z.array(z.string()), rationale: z.string() })).min(1).max(5) }),
  );
  return out.candidates.map((c) => ({ ...c, depends_on: c.depends_on.filter((d) => ids.has(d)) }));
}

// P5 — [model decompose]~ : r8 + r2_2 + r6* → r20*
export async function suggestSteps(graph: { nodes: StepNode[]; edges: Edge[]; columns: string[] }, r2: string, r6: Record<string, string>): Promise<string[]> {
  const out = await callModel(
    `The analysis goal was revised to:\n"""${r2}"""\n\nCurrent workflow:\n${graphText(graph)}\n\nCurrent step instructions:\n` +
      graph.nodes.map((n) => `- ${n.id}: ${r6[n.id] ?? ''}`).join('\n') +
      '\n\nDecompose the revised goal into the steps that are missing or must change so the workflow meets it. Each item: one sentence starting with "Add:" or "Change <step_id>:". ' +
      'JSON: {"suggestions": [string]}',
    z.object({ suggestions: z.array(nonEmpty).max(10) }),
  );
  return out.suggestions;
}

// P6 — [model compose]~ : r2_2 + r6_2* → r2_3
export async function recomposeGoal(r2: string, steps: { title: string; instruction: string }[]): Promise<string> {
  const out = await callModel(
    `Current analysis goal:\n"""${r2}"""\n\nThe user edited the steps of the analysis to:\n${steps.map((s, i) => `${i + 1}. ${s.title}: ${s.instruction}`).join('\n')}\n\n` +
      'Rewrite the goal so it accurately describes what these steps now do. Keep the original wording where still accurate. JSON: {"goal": string}',
    z.object({ goal: nonEmpty }),
  );
  return out.goal;
}

// P7 — [model modify]~ : r15_2 + r16 → r16_2
export async function updateCode(r15: string, r16: string, columns: string[]): Promise<string> {
  const out = await callModel(
    `Step instruction (edited by the user):\n"""${r15}"""\n\nCurrent SQLite code for the step:\n${r16}\n\n` +
      (columns.length ? `Table \`data\` columns: ${columns.join(', ')}\n\n` : '') +
      'Modify the code minimally so it does what the instruction now says. Keep one SELECT statement (CTEs allowed) and the top comment line, updated. JSON: {"sql": string}',
    SqlSchema,
  );
  return checkSelect(out.sql);
}

// P8, P9 — [model translate]~ : r16 + r15 → r15'
export async function describeCode(r15: string, r16: string): Promise<string> {
  const out = await callModel(
    `Previous step instruction:\n"""${r15}"""\n\nThe step code is now:\n${r16}\n\n` +
      'Rewrite the instruction so it accurately describes what the code now does, in the same style and length as the previous instruction. Plain language, no SQL. JSON: {"instruction": string}',
    z.object({ instruction: nonEmpty }),
  );
  return out.instruction;
}

// P11 — [model generate]~ : r8 + r16 + r26 → r27
export async function answerQuestion(graph: { nodes: StepNode[]; edges: Edge[]; columns: string[] }, stepTitle: string, r16: string, r26: string): Promise<string> {
  const out = await callModel(
    `Workflow:\n${graphText(graph)}\n\nCode of the current step "${stepTitle}":\n${r16}\n\nQuestion from the user:\n"""${r26}"""\n\n` +
      'Answer concisely and concretely (max ~150 words), referring to step ids and code where relevant. JSON: {"answer": string}',
    z.object({ answer: nonEmpty }),
  );
  return out.answer;
}
