// Validation of model outputs against the representation types.
import { EDIT_TYPES, type EditType, type Profile, type TermRecord, type TermScores, type TermSelection } from "../shared/types.js";

export function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("expected object");
  return v as Record<string, unknown>;
}
export function str(v: unknown, name: string, min = 1): string {
  if (typeof v !== "string" || v.trim().length < min) throw new Error(`${name} must be a non-empty string`);
  return v.trim();
}
export function strList(v: unknown, name: string, min = 1, max = 50): string[] {
  if (!Array.isArray(v)) throw new Error(`${name} must be an array`);
  const out = v.filter((x) => typeof x === "string" && x.trim()).map((x) => (x as string).trim());
  if (out.length < min) throw new Error(`${name} needs at least ${min} items`);
  return out.slice(0, max);
}
const clamp01 = (n: unknown) => {
  const x = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(x)) throw new Error("score is not a number");
  return Math.max(0, Math.min(1, x));
};

/** r3 + r4: every term of r2 must get both scores in [0,1]. */
export function validateScores(v: unknown, rec: TermRecord): TermScores {
  const o = obj(v);
  const items = Array.isArray(o.scores) ? o.scores : [];
  const byTerm = new Map<string, { r: number; c: number }>();
  for (const it of items) {
    const i = obj(it);
    byTerm.set(String(i.term).toLowerCase(), { r: clamp01(i.relevance), c: clamp01(i.concreteness) });
  }
  const relevance: Record<string, number> = {};
  const concreteness: Record<string, number> = {};
  for (const t of rec.terms) {
    const s = byTerm.get(t.term);
    if (!s) throw new Error(`missing score for "${t.term}"`);
    relevance[t.term] = s.r;
    concreteness[t.term] = s.c;
  }
  return { relevance, concreteness };
}

/** Selections may only refer to terms in the record they select from. */
export function validateSelection(v: unknown, rec: TermRecord, name = "selection"): TermSelection {
  const o = obj(v);
  const allowed = new Set(rec.terms.map((t) => t.term));
  const terms = strList(o.terms, `${name}.terms`).map((t) => t.toLowerCase()).filter((t) => allowed.has(t));
  if (!terms.length) throw new Error(`${name} must contain terms from the candidate list`);
  return { terms: [...new Set(terms)], rationale: typeof o.rationale === "string" ? o.rationale : "" };
}

export function validateEditType(v: unknown): EditType {
  const t = String(obj(v).editType ?? "").toLowerCase().trim();
  if (!(EDIT_TYPES as readonly string[]).includes(t)) throw new Error(`editType must be one of ${EDIT_TYPES.join(", ")}`);
  return t as EditType;
}

export function validateProfile(v: unknown): Profile {
  const o = obj(v);
  const palette = Array.isArray(o.palette)
    ? o.palette.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c.trim())).map((c) => c.trim())
    : [];
  return {
    name: str(o.name, "name"),
    summary: str(o.summary, "summary"),
    audience: typeof o.audience === "string" ? o.audience : "",
    values: Array.isArray(o.values) ? strList(o.values, "values", 0, 12) : [],
    tone: typeof o.tone === "string" ? o.tone : "",
    keywords: strList(o.keywords, "keywords", 1, 20),
    palette: palette.slice(0, 6),
  };
}
