// One prompt per model operation. Each is built only from the representations in the preceding state.

const SPEC_FORMAT = `A chart spec is a JSON object:
{"title": string, "mark": "line"|"bar"|"point"|"area", "x": <field name>, "y": <numeric field name or null for row count>,
 "color": <categorical (string) field name or null>, "aggregate": "none"|"sum"|"mean"|"count", "why": <one sentence>}
Rules: use only field names listed in the schema; y must be a number field; color must be a string field;
bars need a categorical or date x with an aggregate; "none" is only for point (scatter) charts of two number fields.`;

export const SYSTEM = "You are a visualization recommender. You answer with a single JSON object and nothing else.";

function describeContext(body) {
  const { dataset, context } = body;
  const schema = dataset.fields.map((f) => `- ${f.name} (${f.type}${f.distinct != null ? `, ${f.distinct} distinct` : ""}${f.range ? `, range ${f.range}` : ""})`).join("\n");
  const ctx = (context ?? []).map((c) => `- ${c.role}: ${c.description}`).join("\n");
  return `Dataset "${dataset.name}" with ${dataset.rowCount} rows. Schema:\n${schema}\n\nSample rows:\n${JSON.stringify(dataset.sample)}\n\nCharts the user currently has open:\n${ctx || "- none"}`;
}

/** [model select] r1 + r2 + r5_2 + r8 → r9_1 */
export function selectInitialPrompt(body) {
  return `${describeContext(body)}

The user chose the analysis intent: "${body.intent}".
Select the chart that best serves this intent for this dataset (the "main" chart), plus 3 to 5 different alternative charts
that serve the same intent from other angles (other fields, marks, or groupings). Where the user's open charts reveal
fields or series of interest, prefer charts that build on them.

${SPEC_FORMAT}
${body.feedback ? `\nYour previous answer had problems; fix them: ${body.feedback}\n` : ""}
Answer with exactly: {"main": <chart spec>, "alternatives": [<chart spec>, ...], "rationale": <two sentences>}`;
}

/** [model select] r1 + r5_2 + r10 + r11* → r9_2 (loop round) */
export function selectMorePrompt(body) {
  const shown = body.existing.map((s) => `- ${s.title}: ${s.mark} x=${s.x} y=${s.y ?? "count"} color=${s.color ?? "none"} aggregate=${s.aggregate}`).join("\n");
  return `${describeContext(body)}

The user's analysis intent is "${body.intent}". These charts are already shown (main chart first, then the gallery):
${shown}

Select 2 to 4 NEW charts for the gallery that serve the intent and cover fields or perspectives not yet shown.
Do not repeat any combination of mark, x, y, color and aggregate above. If nothing useful is left, return an empty list.

${SPEC_FORMAT}

Answer with exactly: {"alternatives": [<chart spec>, ...], "rationale": <one sentence>}`;
}
