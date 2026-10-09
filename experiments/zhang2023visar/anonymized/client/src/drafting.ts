import { api } from "./api";
import { composeDraft, sectionSignature } from "../../shared/outline";
import type { Draft, OutlineNode } from "../../shared/types";

/**
 * [tool compose] r9 → prompts per section (r11* or r14* or r27* or r40*) → [model generate]~ → texts (r12* or r15* or r28* or r41*)
 * → [tool compose] into the draft r13. Used by P4, P5, P7 and P9.
 */
export async function draftSections(outline: OutlineNode, draft: Draft, sectionIds: string[], reason: string): Promise<Draft> {
  if (!sectionIds.length) return composeDraft(outline, draft, []);
  const r = await api<{ sections: { nodeId: string; text: string }[] }>("sections", { outline, sectionIds, reason });
  return composeDraft(outline, draft, r.sections);
}

/** Sections whose outline subtree changed since their text was generated, plus sections that have no text yet. */
export function changedSections(outline: OutlineNode, draft: Draft, drafted: Record<string, string>): string[] {
  const has = new Set(draft.map((d) => d.nodeId));
  return outline.children.filter((s) => !has.has(s.id) || drafted[s.id] !== sectionSignature(s)).map((s) => s.id);
}

/** Draft sections that no longer exist in the outline. */
export function orphanSections(outline: OutlineNode, draft: Draft): string[] {
  const ids = new Set(outline.children.map((c) => c.id));
  return draft.filter((d) => !ids.has(d.nodeId)).map((d) => d.nodeId);
}
