// Process 1 (model_1 select + 5x expand, tool_2 select, tool_2 compose) and
// Process 3 (tool_2 extract prefix, model_1 expand remaining steps, tool_2 compose).
import { STEP_LABELS, STEP_NAMES, type Path, type PipelineEvent, type Spec, type StepAnswer, type StepName, type TableContext, type Weights } from '../shared/types.ts';
import { availableFields, describeStep, validateStep } from '../shared/steps.ts';
import { composeSpec } from '../shared/spec.ts';
import { callModelJson, MODEL_1 } from './llm.ts';
import { nearestExamples } from './train.ts';

export const BEAM_WIDTH = Number(process.env.BEAM_WIDTH ?? 3);
export const CANDIDATES_PER_BEAM = Number(process.env.CANDIDATES_PER_BEAM ?? 3);
export const RETAINED_K = Number(process.env.RETAINED_K ?? 4);

const SCHEMAS: Record<StepName, string> = {
  columns: '{"columns": [<column name>, ...]}  — the table columns the request needs (for x, y, color, filters, grouping).',
  filter: '{"filters": [{"field": <column>, "op": "="|"!="|">"|"<"|">="|"<="|"in"|"contains", "value": <string|number|array for "in">}]}  — empty list if the request does not restrict rows.',
  aggregate:
    '{"groupby": [<field>...], "aggregate": {"op": "count"|"sum"|"mean"|"median"|"min"|"max"|"distinct", "field": <quantitative field, omitted for count>, "as": <output name like "mean_Salary" or "count">} | null}  — null aggregate and empty groupby when raw rows should be plotted.',
  sort: '{"sort": {"field": <field available now>, "order": "ascending"|"descending"} | null, "limit": <positive integer> | null}  — a limit requires a sort.',
  mark: '{"mark": "bar"|"line"|"point"|"area"|"arc"|"rect"|"tick"}  — arc is a pie chart, point is a scatter plot.',
  encoding:
    '{"x": {"field": <field>, "type": "quantitative"|"nominal"|"ordinal"|"temporal"}, "y": {...}, "color": {...}, "theta": {...}}  — omit unused channels; arc uses theta (+color), others use x and y.',
};

function contextText(ctx: TableContext) {
  return [
    `Table "${ctx.name}" with ${ctx.rowCount} rows. Columns:`,
    ...ctx.columns.map(
      (c) =>
        `- ${c.name} (${c.type}; ${c.distinct} distinct${c.min !== undefined ? `; range ${c.min} – ${c.max}` : ''}; e.g. ${c.samples.slice(0, 6).map((s) => JSON.stringify(s)).join(', ')})`,
    ),
  ].join('\n');
}

const prefixText = (prefix: StepAnswer[]) =>
  prefix.length ? prefix.map((s) => `  ${STEP_LABELS[s.step]}: ${JSON.stringify(stripStep(s))}`).join('\n') : '  (none yet)';

const stripStep = (s: StepAnswer) => {
  const { step: _s, ...rest } = s;
  return rest;
};

function examplesText(w: Weights, utterance: string, step: StepName) {
  const ex = nearestExamples(w, utterance, step, 3);
  if (!ex.length) return '';
  return (
    '\nWorked examples of this same step from training data (other tables):\n' +
    ex
      .map((e) => `Request: "${e.utterance}" (table ${e.table})\nPrevious steps:\n${prefixText(e.prefix)}\nAnswer: ${JSON.stringify(stripStep(e.answer))}`)
      .join('\n\n') +
    '\n'
  );
}

/**
 * One model_1 call for one step across all beams. Step 0 is the `select` operation, later steps `expand`.
 * Returns validated candidate answers with confidences for each beam.
 */
async function modelStep(
  stepIdx: number,
  beams: Path[],
  ctx: TableContext,
  utterance: string,
  weights: Weights,
  nCandidates: number,
): Promise<Path[]> {
  const step = STEP_NAMES[stepIdx];
  const op = stepIdx === 0 ? 'select' : 'expand';
  const prompt = `Operation: ${op} — answer sub-task ${STEP_LABELS[step]} of ${STEP_NAMES.length} for a chart request.

${contextText(ctx)}

User request: "${utterance}"
${examplesText(weights, utterance, step)}
For each partial path below, propose up to ${nCandidates} distinct, plausible answers for this step, most likely first, each with a confidence between 0 and 1 (confidences of one path should sum to at most 1). Different answers should reflect real alternative interpretations of the request; if only one is reasonable, return one.

Answer schema for this step: ${SCHEMAS[step]}
Fields available at this step for each path are listed; only use those.

${beams
  .map(
    (b, i) =>
      `Path ${i}:\n${prefixText(b.steps)}\n  Available fields: ${[...availableFields(ctx, b.steps).entries()].map(([f, t]) => `${f} (${t})`).join(', ')}`,
  )
  .join('\n\n')}

Return JSON only:
{"paths": [{"path": <path index>, "candidates": [{"answer": <answer object>, "confidence": <number>}]}]}`;

  return callModelJson(MODEL_1, prompt, (out) => {
    const result: Path[] = [];
    const errors: string[] = [];
    for (const p of out?.paths ?? []) {
      const beam = beams[Number(p.path)];
      if (!beam) continue;
      for (const c of (p.candidates ?? []).slice(0, nCandidates)) {
        try {
          const ans = validateStep(step, c.answer, ctx, beam.steps);
          const conf = Math.min(Math.max(Number(c.confidence) || 0.01, 0.01), 1);
          result.push({ steps: [...beam.steps, ans], score: beam.score + Math.log(conf) });
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
    }
    if (!result.length) throw new Error(errors.join('; ') || 'no candidates');
    return result;
  });
}

const pathKey = (p: Path) => JSON.stringify(p.steps);

function topBeams(paths: Path[], width: number) {
  const seen = new Set<string>();
  return paths
    .sort((a, b) => b.score - a.score)
    .filter((p) => (seen.has(pathKey(p)) ? false : (seen.add(pathKey(p)), true)))
    .slice(0, width);
}

/** tool_2 select: candidate_paths_6 -> retained_paths (composable, distinct charts, top K) */
export function retainPaths(paths: Path[], ctx: TableContext, k = RETAINED_K): Path[] {
  const seen = new Set<string>();
  const out: Path[] = [];
  for (const p of [...paths].sort((a, b) => b.score - a.score)) {
    try {
      const spec = composeSpec(p.steps, ctx);
      if (!Object.keys(spec.encoding).length) continue;
      const key = JSON.stringify(spec);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    } catch {
      /* not composable */
    }
    if (out.length >= k) break;
  }
  return out;
}

export function titleFor(utterance: string) {
  return utterance.length > 70 ? utterance.slice(0, 67) + '…' : utterance;
}

/** Process 1 from utterance to retained paths and specifications, streaming each beam state. */
export async function generateCharts(ctx: TableContext, utterance: string, weights: Weights, emit: (e: PipelineEvent) => void) {
  let beams: Path[] = [{ steps: [], score: 0 }];
  for (let i = 0; i < STEP_NAMES.length; i++) {
    const candidates = await modelStep(i, beams, ctx, utterance, weights, CANDIDATES_PER_BEAM);
    // candidate_paths_{i+1}
    beams = topBeams(candidates, i === STEP_NAMES.length - 1 ? BEAM_WIDTH * CANDIDATES_PER_BEAM : BEAM_WIDTH);
    emit({ type: 'step', stepIndex: i, step: STEP_NAMES[i], candidatePaths: beams });
  }
  const retainedPaths = retainPaths(beams, ctx);
  const specifications: Spec[] = retainedPaths.map((p) => composeSpec(p.steps, ctx, titleFor(utterance)));
  emit({ type: 'retained', retainedPaths, specifications });
}

/** tool_2 extract: step_answers_2 + step_selection -> retained_prefix */
export function extractPrefix(stepAnswers: StepAnswer[], stepSelection: number): StepAnswer[] {
  return stepAnswers.slice(0, stepSelection + 1);
}

/** Process 3: after a human edits one step, regenerate the remaining steps and recompose. */
export async function regenerateFrom(
  ctx: TableContext,
  utterance: string,
  weights: Weights,
  stepAnswers: StepAnswer[],
  stepSelection: number,
  emit: (e: PipelineEvent) => void,
) {
  // validate the human's edited prefix before using it
  const prefix: StepAnswer[] = [];
  for (const s of extractPrefix(stepAnswers, stepSelection)) prefix.push(validateStep(s.step, s, ctx, prefix));
  let path: Path = { steps: prefix, score: 0 };
  for (let i = prefix.length; i < STEP_NAMES.length; i++) {
    const [best] = topBeams(await modelStep(i, [path], ctx, utterance, weights, 1), 1);
    path = best;
    emit({ type: 'regenerated', stepIndex: i, path });
  }
  const specification = composeSpec(path.steps, ctx, titleFor(utterance));
  emit({ type: 'done', stepAnswers: path.steps, specification });
}

export { describeStep };
