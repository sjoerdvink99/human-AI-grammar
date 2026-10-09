// Deterministic [tool compose] steps.
import type { DatasetInfo, ExecResult, IllustrationPrompt, InsightText, R1Question, R2Settings, R3Examples, R4Prompt, Selection } from "../shared/types";

/** P1 [tool compose] r1 + r2 + r3 → r4 */
export function composeAnalystPrompt(r1: R1Question, r2: R2Settings, r3: R3Examples, ds: DatasetInfo): R4Prompt {
  const schema = ds.columns.map((c) => `- ${c.name} (${c.type}); e.g. ${c.examples.join(", ")}`).join("\n");
  const focus = r2.focusColumns.length ? `Pay particular attention to these columns: ${r2.focusColumns.join(", ")}.` : "";
  const examples = r3.filter((e) => e.trim()).map((e) => `- ${e.trim()}`).join("\n") || "- (none given)";
  return [
    `QUESTION: ${r1.trim()}`,
    ``,
    `DATASET "${ds.name}" (${ds.rowCount} rows). Columns:`,
    schema,
    ``,
    `AUDIENCE: ${r2.audience || "general readers"}`,
    `TONE: ${r2.tone}`,
    focus,
    `Propose ${r2.numCandidates} distinct analyses that could reveal insights answering the question.`,
    ``,
    `The final insights will be written in the style of these examples:`,
    examples,
  ].filter((l) => l !== "").join("\n");
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));

/** P1 [tool compose] r6 → r7_1: template sentence per execution result. */
export function composeResultSentence(r: ExecResult): InsightText {
  if (r.error || r.rows.length === 0) return { id: r.specId, text: `${r.title}: no result (${r.error ?? "empty"}).` };
  const what = r.description;
  if (r.rows.length === 1) return { id: r.specId, text: `${r.title}: the ${what} is ${fmt(r.rows[0].value)} (n=${r.rows[0].n}).` };
  const top = r.rows[0];
  const bottom = r.rows[r.rows.length - 1];
  const ratio = bottom.value !== 0 ? top.value / bottom.value : NaN;
  const list = r.rows.slice(0, 6).map((x) => `${x.group}=${fmt(x.value)} (n=${x.n})`).join("; ");
  return {
    id: r.specId,
    text: `${r.title}: ${what}. Top: ${top.group} at ${fmt(top.value)}; bottom: ${bottom.group} at ${fmt(bottom.value)}` +
      (isFinite(ratio) ? ` (${fmt(ratio)}× difference)` : "") + `. Overall ${fmt(r.overall.value)} across ${r.overall.n} rows. Values: ${list}.`,
  };
}

/** P3 [tool compose] r14 → r15: one illustration prompt per selection. */
export function composeIllustrationPrompts(r14: Selection[]): IllustrationPrompt[] {
  return r14.map((s, i) => ({
    id: s.id,
    caption: s.caption,
    prompt: [
      `Panel ${i + 1} of ${r14.length} in a data comic.`,
      `Scene to depict: ${s.text.trim()}`,
      `Caption shown under the panel (do NOT draw it inside the image): ${s.caption}`,
    ].join("\n"),
  }));
}
