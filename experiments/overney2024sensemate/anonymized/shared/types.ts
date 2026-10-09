// Types named after the design's identifiers (version suffix dropped).

export type CodeId = string;

/** r1 (collection) / r3 (selected): a text document. */
export interface Doc {
  id: string;
  title: string;
  text: string;
}

export interface Code {
  id: CodeId;
  name: string;
  definition: string;
  example: string;
}

/** r2: the codebook record — defines the fixed category set used by every label. */
export interface Codebook {
  name: string;
  codes: Code[];
}

/** A character span inside a document. Used for r16, r18, r23. */
export interface Span {
  text: string;
  start: number;
  end: number;
}

/** r12 item / r13: a model-suggested coded span. */
export interface Suggestion extends Span {
  id: string;
  docId: string;
  codeId: CodeId;
  confidence: number;
}

/** r14 */
export type Verdict = 'accept' | 'reject';
/** r15: document-level label assigned by tool from r13 + r14 */
export type AppliedCode = CodeId | 'none';
/** r21 item */
export type PassageVerdict = 'applies' | 'not';

/** r19 */
export interface Excerpt extends Span {
  id: string;
  docId: string;
  createdAt: string;
}

/** r24 */
export interface Segment extends Span {
  id: string;
  docId: string;
  codeId: CodeId;
  source: 'manual';
  createdAt: string;
}

/** r8: per-sentence salience scores, aligned with sentences. */
export interface SalienceResult {
  sentences: Span[];
  salience: number[];
}

/** r20 item with its r21 verdict (if any). */
export interface RelatedPassage extends Span {
  overlap: string[];
  verdict?: PassageVerdict;
}

export interface Store {
  documents: Doc[]; // r1
  codebook: Codebook; // r2
  documentCodes: Record<string, CodeId[]>; // r4 per doc
  salience: Record<string, SalienceResult>; // r8 per doc
  suggestions: Record<string, Suggestion[]>; // r12 per doc
  verdicts: Record<string, Verdict>; // r14 per suggestion id
  appliedCodes: Record<string, Record<string, AppliedCode>>; // r15 per doc, keyed by suggestion id
  passageVerdicts: Record<string, Record<string, PassageVerdict>>; // r21 per suggestion, keyed by "start-end"
  excerpts: Excerpt[]; // r19
  segments: Segment[]; // r24
}

export function splitSentences(text: string): Span[] {
  const out: Span[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (!t) continue;
    const start = m.index + lead;
    out.push({ text: t, start, end: start + t.length });
  }
  return out;
}
