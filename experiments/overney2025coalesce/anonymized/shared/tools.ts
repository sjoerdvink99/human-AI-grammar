// Deterministic tool steps of the design.
import type { Assignment, Brief, Doc, Label, ThemeMap } from "./types.ts";

const FIELD_NAMES: Record<keyof Brief, string> = {
  topic: "Topic",
  genre: "Genre / form",
  audience: "Audience",
  tone: "Tone",
  length: "Length",
  keyPoints: "Key points to cover",
};

/** P2 [tool_1 compose]: r1 brief + r3 request → r4 composed prompt. */
export function composePrompt(brief: Brief, request: string): string {
  const lines = ["Write a document according to this brief."];
  for (const key of Object.keys(FIELD_NAMES) as (keyof Brief)[]) {
    const v = brief[key]?.trim();
    if (v) lines.push(`- ${FIELD_NAMES[key]}: ${v}`);
  }
  const r = request.trim();
  if (r) lines.push("", `Additional request from the writer: ${r}`);
  return lines.join("\n");
}

/** P8 [tool_2 translate]: r5 document + r19 labels + r20 assignments → r21 theme map (matrix data, drawn as SVG). */
export function translateThemeMap(doc: Doc, labels: Label[], assignments: Assignment[]): ThemeMap {
  const known = new Set(labels.map((l) => l.id));
  const paraIds = new Set(doc.paragraphs.map((p) => p.id));
  const cells = assignments.filter((a) => known.has(a.labelId) && paraIds.has(a.paragraphId));
  const n = doc.paragraphs.length || 1;
  return {
    rows: doc.paragraphs.map((p, index) => ({
      paragraphId: p.id,
      index,
      preview: p.text.length > 60 ? p.text.slice(0, 57) + "…" : p.text,
    })),
    cols: labels.map((l) => ({
      labelId: l.id,
      name: l.name,
      coverage: cells.filter((c) => c.labelId === l.id).reduce((s, c) => s + c.strength, 0) / n,
    })),
    cells,
  };
}

/** Render a document as numbered paragraphs for prompts. */
export function docToText(doc: Doc): string {
  return [`Title: ${doc.title}`, ...doc.paragraphs.map((p) => `[${p.id}] ${p.text}`)].join("\n\n");
}

export function briefToText(brief: Brief): string {
  return (Object.keys(FIELD_NAMES) as (keyof Brief)[])
    .map((k) => `${FIELD_NAMES[k]}: ${brief[k]?.trim() || "(empty)"}`)
    .join("\n");
}
