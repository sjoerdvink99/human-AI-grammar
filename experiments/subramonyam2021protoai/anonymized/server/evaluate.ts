// [model evaluate]: (r3 + r2 + r4) -> r5
import type { EvaluateRequest, EvaluationSpec, Row, Table, EvaluatorTemplate } from "../shared/types.ts";
import { callModel, extractJson } from "./model.ts";
import { TEMPLATES } from "./templates.ts";

export const BATCH_SIZE = 15;
const CONCURRENCY = 3;

export interface Judgement {
  value: string | number | null;
  rationale: string;
}

/** Validate the spec (r4) against the dataset (r2) before calling the model. */
export function validateRequest(req: EvaluateRequest): string | null {
  const { dataset, spec } = req;
  if (!dataset?.rows?.length) return "Dataset (r2) is empty.";
  if (!spec) return "Evaluation spec (r4) missing.";
  if (!spec.targetColumns.length) return "Choose at least one column to evaluate.";
  for (const c of spec.targetColumns) if (!dataset.columns.includes(c)) return `Unknown column: ${c}`;
  if (!spec.criteria.trim()) return "Criteria must not be empty.";
  if (!/^[A-Za-z_][A-Za-z0-9_ ]*$/.test(spec.outputColumn)) return "Output column name is invalid.";
  if (spec.outputType === "label" && spec.labels.filter((l) => l.trim()).length < 2)
    return "Provide at least two labels.";
  if (spec.outputType === "score" && !(spec.scaleMax > spec.scaleMin)) return "Scale max must exceed min.";
  return null;
}

/** Build the prompt only from r3 (template), r2 (rows), and r4 (spec). */
export function buildPrompt(template: EvaluatorTemplate | undefined, spec: EvaluationSpec, rows: { index: number; row: Row }[]): string {
  const output =
    spec.outputType === "label"
      ? `"value" must be exactly one of: ${spec.labels.map((l) => JSON.stringify(l)).join(", ")}.`
      : `"value" must be a number between ${spec.scaleMin} and ${spec.scaleMax} (inclusive).`;
  const items = rows.map(({ index, row }) => {
    const fields: Record<string, unknown> = {};
    for (const c of spec.targetColumns) fields[c] = row[c];
    return { row: index, ...fields };
  });
  return [
    `You are an evaluator applying the "${template?.name ?? spec.templateId}" evaluation (${template?.category ?? "custom"}) to rows of a dataset.`,
    template?.description ? `Evaluation purpose: ${template.description}` : "",
    `Criteria:\n${spec.criteria}`,
    `Evaluate the fields ${spec.targetColumns.map((c) => `"${c}"`).join(", ")} of each row independently.`,
    `Output rule: ${output}`,
    spec.includeRationale ? `Also give a one-sentence "rationale".` : `Set "rationale" to "".`,
    `Rows (JSON):\n${JSON.stringify(items, null, 0)}`,
    `Respond with ONLY a JSON object of the form {"results":[{"row":<row number>,"value":<value>,"rationale":"..."}]} containing one entry per row above. No prose, no code fences.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Enforce r4's output constraints where r5 is produced. */
export function normalizeValue(spec: EvaluationSpec, raw: unknown): string | number | null {
  if (spec.outputType === "label") {
    if (typeof raw !== "string") return null;
    const hit = spec.labels.find((l) => l.trim().toLowerCase() === raw.trim().toLowerCase());
    return hit ?? null;
  }
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < spec.scaleMin || n > spec.scaleMax) return null;
  return n;
}

export function parseJudgements(spec: EvaluationSpec, text: string, indices: number[]): Map<number, Judgement> {
  const out = new Map<number, Judgement>();
  let parsed: any;
  try {
    parsed = extractJson(text);
  } catch {
    return out;
  }
  const list: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.results) ? parsed.results : [];
  const wanted = new Set(indices);
  for (const item of list) {
    const idx = Number(item?.row);
    if (!wanted.has(idx)) continue;
    const value = normalizeValue(spec, item?.value);
    if (value === null) continue;
    out.set(idx, { value, rationale: typeof item?.rationale === "string" ? item.rationale : "" });
  }
  return out;
}

export async function evaluateRows(
  req: EvaluateRequest,
  onProgress: (done: number, total: number) => void,
  warnings: string[],
  model = callModel,
): Promise<Table> {
  const { dataset, spec, selection } = req;
  const template = TEMPLATES.find((t) => t.id === selection);
  const results = new Map<number, Judgement>();
  const batches: number[][] = [];
  for (let i = 0; i < dataset.rows.length; i += BATCH_SIZE)
    batches.push(dataset.rows.slice(i, i + BATCH_SIZE).map((_, j) => i + j));

  let done = 0;
  const runBatch = async (indices: number[]) => {
    let pending = indices;
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      try {
        const prompt = buildPrompt(template, spec, pending.map((index) => ({ index, row: dataset.rows[index] })));
        const got = parseJudgements(spec, await model(prompt), pending);
        for (const [k, v] of got) results.set(k, v);
      } catch (e) {
        if (attempt === 1) warnings.push(`Batch starting at row ${indices[0]}: ${(e as Error).message}`);
      }
      pending = pending.filter((i) => !results.has(i));
    }
    if (pending.length) warnings.push(`${pending.length} row(s) got no valid judgement and were left empty: ${pending.join(", ")}`);
    done += indices.length;
    onProgress(done, dataset.rows.length);
  };

  const queue = [...batches];
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (queue.length) await runBatch(queue.shift()!);
    }),
  );

  const outCol = spec.outputColumn.trim();
  const ratCol = `${outCol}_rationale`;
  const columns = dataset.columns.filter((c) => c !== outCol && c !== ratCol);
  columns.push(outCol);
  if (spec.includeRationale) columns.push(ratCol);
  const rows = dataset.rows.map((row, i) => {
    const j = results.get(i);
    const r: Row = { ...row, [outCol]: j?.value ?? null };
    if (spec.includeRationale) r[ratCol] = j?.rationale ?? null;
    return r;
  });
  return { columns, rows };
}
