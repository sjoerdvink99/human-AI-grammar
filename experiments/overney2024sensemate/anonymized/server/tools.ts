// Deterministic [tool ...] steps. Each is named after its design operation and identifiers.
import { randomUUID } from 'node:crypto';
import {
  splitSentences,
  type AppliedCode,
  type Codebook,
  type CodeId,
  type Doc,
  type Excerpt,
  type RelatedPassage,
  type Segment,
  type Span,
  type Suggestion,
  type Verdict,
} from '../shared/types.ts';

/** Process 2 — [tool extract]: r2 + r5 → r6 (definition) + r7 (example). */
export function extractCodeEntry(codebook: Codebook, selectedCode: CodeId): { codeDefinition: string; codeExample: string } {
  const code = codebook.codes.find((c) => c.id === selectedCode);
  if (!code) throw new Error(`Unknown code ${selectedCode}`);
  return { codeDefinition: code.definition, codeExample: code.example };
}

/** Locate a verbatim span in the document; tolerant to whitespace and quote differences. */
export function locateSpan(text: string, span: string, from = 0): Span | null {
  const needle = span.trim();
  if (!needle) return null;
  let idx = text.indexOf(needle, from);
  if (idx < 0) idx = text.indexOf(needle);
  if (idx >= 0) return { text: needle, start: idx, end: idx + needle.length };
  // whitespace/quote tolerant match
  const esc = needle
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
    .replace(/['’‘]/g, "['’‘]")
    .replace(/["“”]/g, '["“”]');
  const m = new RegExp(esc, 'i').exec(text);
  if (!m) return null;
  return { text: text.slice(m.index, m.index + m[0].length), start: m.index, end: m.index + m[0].length };
}

/**
 * Process 3 — [tool compose]: r9* + r10* + r11* → r12*.
 * Validates model output: spans must occur verbatim in r3, codes must be in the codebook,
 * confidences are clamped to [0,1]; invalid or duplicate items are dropped.
 */
export function composeSuggestions(
  doc: Doc,
  codebook: Codebook,
  candidateSpans: string[],
  spanCodes: string[],
  spanConfidences: number[],
): Suggestion[] {
  const valid = new Set(codebook.codes.map((c) => c.id));
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  candidateSpans.forEach((s, i) => {
    const codeId = spanCodes[i];
    if (!valid.has(codeId)) return;
    const loc = locateSpan(doc.text, s);
    if (!loc) return;
    const key = `${loc.start}-${loc.end}-${codeId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const raw = Number(spanConfidences[i]);
    const confidence = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw > 1 ? raw / 100 : raw)) : 0.5;
    out.push({ id: randomUUID(), docId: doc.id, codeId, confidence, ...loc });
  });
  return out.sort((a, b) => a.start - b.start);
}

/** Process 5 — [tool assign]: r13 + r14 → r15. Accepted suggestion applies its code to the document. */
export function assignAppliedCode(activeSuggestion: Suggestion, verdict: Verdict): AppliedCode {
  return verdict === 'accept' ? activeSuggestion.codeId : 'none';
}

/** Process 6 — [tool translate]: r16 (+ r3) → r17, a strip map of every occurrence of the phrase in the document. */
export function translatePhraseMap(doc: Doc, selectedPhrase: Span, width = 600, height = 36): string {
  const len = Math.max(1, doc.text.length);
  const needle = selectedPhrase.text.trim().toLowerCase();
  const hay = doc.text.toLowerCase();
  const hits: number[] = [];
  if (needle) {
    let i = hay.indexOf(needle);
    while (i >= 0) {
      hits.push(i);
      i = hay.indexOf(needle, i + 1);
    }
  }
  const x = (p: number) => ((p / len) * (width - 4) + 2).toFixed(1);
  const marks = hits
    .map((h) => {
      const isSel = h === selectedPhrase.start;
      return `<rect x="${x(h)}" y="${isSel ? 4 : 10}" width="${Math.max(3, (needle.length / len) * width).toFixed(1)}" height="${isSel ? 24 : 12}" fill="${isSel ? '#2f5fd0' : '#8aa4e6'}" rx="1"><title>offset ${h}</title></rect>`;
    })
    .join('');
  const sentenceTicks = splitSentences(doc.text)
    .map((s) => `<line x1="${x(s.start)}" x2="${x(s.start)}" y1="30" y2="34" stroke="#999" />`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="${hits.length} occurrence(s) of the phrase in the document"><rect x="0" y="16" width="${width}" height="2" fill="#ddd"/>${sentenceTicks}${marks}</svg>`;
}

/** Process 7 — [tool compose]: r18 → r19. */
export function composeExcerpt(doc: Doc, editedPhrase: Span): Excerpt {
  const text = doc.text.slice(editedPhrase.start, editedPhrase.end);
  if (!text.trim()) throw new Error('Empty excerpt');
  return { id: randomUUID(), docId: doc.id, text, start: editedPhrase.start, end: editedPhrase.end, createdAt: new Date().toISOString() };
}

const STOP = new Set(
  'a an the and or but if so to of in on at for with from by as is are was were be been being i me my we our you your he she it they them their this that these those not no do does did have has had can could would should will just there here than then about into over after before very really some any all only also which who what when where how because while am anyway'.split(' '),
);

export function terms(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[a-z][a-z'’]+/g) ?? [])]
    .map((t) => t.replace(/['’]s$/, ''))
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/**
 * Process 8 — [tool compose]: r3 + r13 + r14 → r20*.
 * Other sentences of the document that share content terms with the reviewed suggestion
 * (and with its code definition when the verdict was "accept").
 */
export function composeRelatedPassages(doc: Doc, codebook: Codebook, s: Suggestion, verdict: Verdict, max = 5): RelatedPassage[] {
  const code = codebook.codes.find((c) => c.id === s.codeId);
  const query = new Set(terms(s.text + (verdict === 'accept' && code ? ' ' + code.definition + ' ' + code.name : '')));
  return splitSentences(doc.text)
    .filter((sent) => sent.end <= s.start || sent.start >= s.end)
    .map((sent) => ({ ...sent, overlap: terms(sent.text).filter((t) => query.has(t)) }))
    .filter((p) => p.overlap.length > 0)
    .sort((a, b) => b.overlap.length - a.overlap.length || a.start - b.start)
    .slice(0, max);
}

/** Process 9 — [tool compose]: r22 + r23 (+ r3) → r24. */
export function composeSegment(doc: Doc, codebook: Codebook, chosenCode: CodeId, manualSpan: Span): Segment {
  if (!codebook.codes.some((c) => c.id === chosenCode)) throw new Error('Code not in codebook');
  const text = doc.text.slice(manualSpan.start, manualSpan.end);
  if (!text.trim()) throw new Error('Empty span');
  return { id: randomUUID(), docId: doc.id, codeId: chosenCode, text, start: manualSpan.start, end: manualSpan.end, source: 'manual', createdAt: new Date().toISOString() };
}
