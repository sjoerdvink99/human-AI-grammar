// The three model operations of the design. One prompt per operation, built only from the
// representations in the state that precedes it.
import { CHECKS, CHECK_IDS, isCheckId, type CheckId } from '../../shared/checks';
import type { CorpusLabel, FeatureRow, FeatureVector, Scores, VegaLiteSpec, Weights } from '../../shared/types';
import { FEATURE_NAMES } from '../tools/extract';
import { callModelJson } from './provider';

const finite = (x: unknown, what: string): number => {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${what} must be a finite number`);
  return x;
};
const unit = (x: unknown, what: string) => {
  const n = finite(x, what);
  if (n < 0 || n > 1) throw new Error(`${what} must be in [0,1]`);
  return n;
};
const catalog = () => CHECK_IDS.map((id) => `- ${id}: ${CHECKS[id].description}`).join('\n');

// ---------------------------------------------------------------------------------------------
// Process 1 — [model train]: r3 (feature table) + r2 (labels) → r4 (weights)
// ---------------------------------------------------------------------------------------------
export async function trainWeights(featureTable: FeatureRow[], labels: CorpusLabel[]): Promise<Weights> {
  const byId = new Map(labels.map((l) => [l.id, l.quality]));
  const rows = featureTable.filter((r) => byId.has(r.id));
  if (rows.length < 3) throw new Error('Need at least 3 labelled feature rows to train');
  const header = ['id', ...FEATURE_NAMES, 'quality'].join(',');
  const csv = rows.map((r) => [r.id, ...FEATURE_NAMES.map((f) => r[f]), byId.get(r.id)].join(',')).join('\n');

  const system =
    'You are the learning component of a visualization-quality model. You fit a linear model ' +
    'quality ≈ sigmoid(bias + Σ weight_f · feature_f) to labelled training data. You reply with JSON only.';
  const prompt = `Training data (CSV; quality is the label in [0,1]):
${header}
${csv}

Fit the linear model as well as you can (as if by regularised logistic regression). Weights should be in [-5, 5].
Reply with JSON only, exactly this shape:
{"bias": number, "weights": {${FEATURE_NAMES.map((f) => `"${f}": number`).join(', ')}}}`;

  return callModelJson({ system, prompt }, (x) => {
    const weights: Record<string, number> = {};
    for (const f of FEATURE_NAMES) weights[f] = Math.max(-5, Math.min(5, finite(x?.weights?.[f], `weights.${f}`)));
    return { bias: finite(x?.bias, 'bias'), weights, trainedAt: new Date().toISOString(), nTrain: rows.length };
  });
}

interface AssessContext {
  weights: Weights; // r4
  spec: VegaLiteSpec; // r5
  dataFeatures: FeatureVector; // r9
  chartFeatures: FeatureVector; // r10
  imagePath?: string; // r8
}

function contextBlock(c: AssessContext) {
  const spec = structuredClone(c.spec);
  delete spec.data;
  return `Learned quality model (r4; quality ≈ sigmoid(bias + Σ w·x)):
${JSON.stringify({ bias: c.weights.bias, weights: c.weights.weights })}

Vega-Lite specification (r5, data omitted):
${JSON.stringify(spec, null, 1)}

Data features (r9): ${JSON.stringify(c.dataFeatures)}
Chart features (r10): ${JSON.stringify(c.chartFeatures)}
${c.imagePath ? 'The rendered chart image (r8) is provided as an image file.' : 'No chart image is available.'}`;
}

// ---------------------------------------------------------------------------------------------
// Process 2 — [model select]: r4 + r5 + r9 + r10 + r8 → r11* (selected checks)
// ---------------------------------------------------------------------------------------------
export async function selectChecks(c: AssessContext): Promise<CheckId[]> {
  const system =
    'You are a visualization design reviewer. Given a chart, choose which design checks from a fixed catalog ' +
    'are relevant to assess it. You reply with JSON only.';
  const prompt = `${contextBlock(c)}

Check catalog (choose ids only from this list):
${catalog()}

Select every check that is relevant to this chart (typically 3–8). Reply with JSON only:
{"checks": ["check_id", ...]}`;
  return callModelJson({ system, prompt, imagePaths: c.imagePath ? [c.imagePath] : undefined }, (x) => {
    if (!Array.isArray(x?.checks)) throw new Error('"checks" must be an array');
    const ids = [...new Set(x.checks.filter(isCheckId))] as CheckId[];
    if (!ids.length) throw new Error(`No valid check ids; valid ids are ${CHECK_IDS.join(', ')}`);
    return ids;
  });
}

// ---------------------------------------------------------------------------------------------
// Process 2 — [model evaluate]: r4 + r5 + r9 + r10 + r8 + r11* → r12 (model scores)
// ---------------------------------------------------------------------------------------------
export async function evaluateChecks(c: AssessContext, selected: CheckId[]): Promise<Scores> {
  const system =
    'You are a visualization quality judge. You score a chart on given design checks, combining what you see ' +
    'with a learned linear quality model. You reply with JSON only.';
  const prompt = `${contextBlock(c)}

Checks to score (r11):
${selected.map((id) => `- ${id}: ${CHECKS[id].description}`).join('\n')}

For each check give a score in [0,1] (1 = fully satisfied, 0 = badly violated).
Also give an overall quality score in [0,1]; use the learned model's prediction on the features as a prior
and adjust it by your own judgement of the chart.
Reply with JSON only: {"perCheck": {${selected.map((id) => `"${id}": number`).join(', ')}}, "overall": number}`;
  return callModelJson({ system, prompt, imagePaths: c.imagePath ? [c.imagePath] : undefined }, (x) => {
    const perCheck: Partial<Record<CheckId, number>> = {};
    for (const id of selected) perCheck[id] = unit(x?.perCheck?.[id], `perCheck.${id}`);
    return { perCheck, overall: unit(x?.overall, 'overall') };
  });
}
