// Validation of generative outputs. Every model reply is parsed and checked before it reaches the UI.
import { EVIDENCE_TYPES, type DiscussionPoint, type EvidenceSuggestion, type Fallacy } from "../src/shared/types";

export class ValidationError extends Error {}

/** Extract the first JSON value from a model reply (tolerates code fences or stray prose). */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    const end = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new ValidationError("reply was not JSON");
  }
}

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");

/** A list of 1..max non-empty, de-duplicated strings under key `key`. */
export function stringList(raw: unknown, key: string, min = 1, max = 8): string[] {
  const arr = (raw as Record<string, unknown>)?.[key];
  if (!Array.isArray(arr)) throw new ValidationError(`missing array "${key}"`);
  const items = [...new Set(arr.map(clean).filter((s) => s.length > 0 && s.length < 2000))].slice(0, max);
  if (items.length < min) throw new ValidationError(`"${key}" had fewer than ${min} usable items`);
  return items;
}

export function paragraph(raw: unknown, key = "text"): string {
  const s = clean((raw as Record<string, unknown>)?.[key]);
  if (!s) throw new ValidationError(`missing "${key}"`);
  if (s.length > 4000) throw new ValidationError("paragraph too long");
  return s;
}

export function discussionPoints(raw: unknown, aspect: string): DiscussionPoint[] {
  return stringList(raw, "points", 1, 4).map((point) => ({ aspect, point }));
}

export function fallacies(raw: unknown): Fallacy[] {
  const arr = (raw as Record<string, unknown>)?.fallacies;
  if (!Array.isArray(arr)) throw new ValidationError('missing array "fallacies"');
  // An empty list is a valid verdict: no weaknesses found.
  return arr
    .map((f) => ({ name: clean(f?.name), explanation: clean(f?.explanation) }))
    .filter((f) => f.name && f.explanation)
    .slice(0, 6);
}

export function evidence(raw: unknown): EvidenceSuggestion[] {
  const arr = (raw as Record<string, unknown>)?.evidence;
  if (!Array.isArray(arr)) throw new ValidationError('missing array "evidence"');
  const items = arr
    .map((e) => ({ type: clean(e?.type).toLowerCase(), text: clean(e?.text) }))
    .filter((e): e is EvidenceSuggestion => EVIDENCE_TYPES.includes(e.type as never) && !!e.text)
    .slice(0, 8);
  if (items.length === 0) throw new ValidationError("no evidence of a valid type (ethos, pathos, logos, example)");
  return items;
}
