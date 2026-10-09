// [model …] steps from design.json: one prompt per operation, built only from the preceding state.
import type { z } from "zod";
import { callModel } from "./provider";
import {
  CandidatesSchema,
  ExplainerSchema,
  OverviewSchema,
  AnalogyRecordSchema,
  type Inputs,
  type RefineRequest,
} from "../src/schema";

const RECORD_SHAPE = `{"title": string, "sourceDomain": string, "explanation": string (2-5 sentences), "mappings": [{"source": string, "target": string}] (2-5 items), "limitations": string (1-2 sentences)}`;

const JSON_RULE = "Respond with a single JSON object only — no prose before or after, no markdown fences.";

/** Extract the first JSON object from a reply and validate it; retry once on failure. */
export async function callJSON<T>(prompt: string, schema: z.ZodType<T>, call = callModel): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous reply was invalid (${lastErr}). ${JSON_RULE}`;
    const text = await call(p);
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) {
      lastErr = "no JSON object found";
      continue;
    }
    try {
      const res = schema.safeParse(JSON.parse(text.slice(start, end + 1)));
      if (res.success) return res.data;
      lastErr = res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ").slice(0, 300);
    } catch (e) {
      lastErr = `JSON parse error: ${(e as Error).message}`;
    }
  }
  throw new Error(`Model output failed validation: ${lastErr}`);
}

const ctx = (i: Inputs) => `<concept>\n${i.concept}\n</concept>\n\n<audience>\n${i.audience}\n</audience>`;

/** P1 [model generate]~ : r1 + r2 → r3 */
export function generateOverview(i: Inputs) {
  return callJSON(
    `You write plain-language overviews of concepts for a specific reader.

${ctx(i)}

Write an overview (120-220 words) of the concept for this audience. Use vocabulary the audience knows, define any unavoidable jargon, and do not use analogies (those are developed separately).

${JSON_RULE} Shape: {"overview": string}`,
    OverviewSchema,
  );
}

/** P2 [model generate]~ : r1 + r2 → r6* + r7* */
export function generateCandidates(i: Inputs, n = 5) {
  return callJSON(
    `You generate candidate analogies that explain a concept to a specific reader, and critique each one honestly.

${ctx(i)}

Produce ${n} distinct analogy candidates. Each should draw on a different source domain the audience is likely familiar with. For each, give a structured analogy and a critique (2-3 sentences) assessing its accuracy, how familiar the source domain is to this audience, and where it could mislead.

${JSON_RULE} Shape: {"candidates": [{"record": ${RECORD_SHAPE}, "critique": string}]}`,
    CandidatesSchema,
  ).then((r) => r.candidates.slice(0, n));
}

/** P3 [model modify]~ : r1 + r2 + r8 + r9 + r10_2 + r13 → r10 */
export function refineAnalogy(r: RefineRequest) {
  return callJSON(
    `You revise a structured analogy according to reviewer feedback.

${ctx(r)}

<original_candidate>
${r.current}
</original_candidate>

<original_critique>
${r.currentCritique}
</original_critique>

<current_record>
${JSON.stringify(r.annotated.record, null, 2)}
</current_record>

<revision_instruction>
${r.refinePrompt}
</revision_instruction>

Return the revised analogy record. Address the reviewer instruction directly while keeping the analogy accurate for the concept and familiar to the audience.

${JSON_RULE} Shape: ${RECORD_SHAPE}`,
    AnalogyRecordSchema,
  );
}

/** P4 [model compose]~ : r3 + r15* → r16 */
export function composeExplainer(overview: string, kept: string[]) {
  const list = kept.map((k, idx) => `<analogy n="${idx + 1}">\n${k}\n</analogy>`).join("\n\n");
  return callJSON(
    `You compose a short explainer article from an overview and a set of reviewed analogies.

<overview>
${overview}
</overview>

${list}

Write an explainer (250-450 words) that builds on the overview and weaves in every analogy above in a sensible order, each introduced where it helps most, noting briefly where each analogy breaks down. Plain paragraphs separated by blank lines, no markdown headings or bullet lists. Also give a short headline.

${JSON_RULE} Shape: {"headline": string, "body": string}`,
    ExplainerSchema,
  );
}
