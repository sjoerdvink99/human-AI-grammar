import type { Paragraph } from "./types";

let counter = 0;
export function newUid(): string {
  counter += 1;
  return `p${Date.now().toString(36)}${counter}`;
}

export function toParagraphs(texts: string[]): Paragraph[] {
  // Models sometimes copy the "(3)" numbering used in prompts; strip it.
  return texts
    .map((t) => t.trim().replace(/^\(\d+\)\s*/, ""))
    .filter(Boolean)
    .map((annotated) => ({ uid: newUid(), annotated }));
}

/** Split model text into paragraph texts (used when output holds several paragraphs). */
export function splitParagraphs(text: string): string[] {
  return text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
}

/**
 * Relation ids must be unique across r4. New paragraphs from the model may reuse $R numbers,
 * so after every compose we renumber relations in reading order. Entity ids are kept (they carry coreference).
 */
export function renumberRelations(paragraphs: Paragraph[]): Paragraph[] {
  let n = 0;
  return paragraphs.map((p) => ({
    ...p,
    annotated: p.annotated.replace(/\(\s*\$R\d+\s*,/g, () => `($R${++n},`),
  }));
}

/** Tool compose (processes 5, 7): insert new paragraphs (r24/r30) into r4 after `index` (-1 = start). */
export function insertParagraphs(paragraphs: Paragraph[], index: number, texts: string[]): Paragraph[] {
  const next = [...paragraphs.slice(0, index + 1), ...toParagraphs(texts), ...paragraphs.slice(index + 1)];
  return renumberRelations(next);
}

/** Tool compose (process 6): replace a paragraph with its expansion (r27). */
export function replaceParagraph(paragraphs: Paragraph[], index: number, texts: string[]): Paragraph[] {
  const next = [...paragraphs.slice(0, index), ...toParagraphs(texts), ...paragraphs.slice(index + 1)];
  return renumberRelations(next);
}

/** Tool modify (process 2): r4_1 + r11* -> r4_2. Repaired paragraphs keep their uid. */
export function applyRepairs(paragraphs: Paragraph[], repairs: { index: number; annotated: string }[]): Paragraph[] {
  const next = paragraphs.map((p) => ({ ...p }));
  for (const r of repairs) if (next[r.index]) next[r.index].annotated = r.annotated.trim();
  return renumberRelations(next);
}

/** Tool modify (process 14): delete the selected paragraph (r54). */
export function deleteParagraph(paragraphs: Paragraph[], index: number): Paragraph[] {
  return renumberRelations(paragraphs.filter((_, i) => i !== index));
}

/** Tool modify (process 15): move paragraph r55 to position r56. */
export function moveParagraph(paragraphs: Paragraph[], from: number, to: number): Paragraph[] {
  if (from === to || from < 0 || to < 0 || from >= paragraphs.length || to >= paragraphs.length) return paragraphs;
  const next = [...paragraphs];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return renumberRelations(next);
}
