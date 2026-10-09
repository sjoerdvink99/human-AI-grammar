/**
 * tool_4: scientific PDF parser. Extracts body text, the bibliography, and
 * citing sentences (citation_contexts) with their cited bibliography entries.
 */
import fs from 'node:fs';
import type { BibEntry, CitationContext, Work } from '../types.js';

interface Line {
  text: string;
  x: number;
  page: number;
}

export interface ParsedPdf {
  title: string;
  body: string;
  bibliography: BibEntry[];
}

async function pdfLines(file: string): Promise<Line[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, verbosity: 0, isEvalSupported: false }).promise;
  const lines: Line[] = [];
  const maxPages = Math.min(doc.numPages, 40);
  for (let p = 1; p <= maxPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let cur: Line | null = null;
    let lastY: number | null = null;
    for (const it of content.items as any[]) {
      if (typeof it.str !== 'string') continue;
      const x = it.transform[4];
      const y = it.transform[5];
      if (!cur || (lastY !== null && Math.abs(y - lastY) > 2)) {
        if (cur && cur.text.trim()) lines.push(cur);
        cur = { text: '', x, page: p };
      }
      cur.text += it.str;
      if (it.hasEOL) {
        if (cur.text.trim()) lines.push(cur);
        cur = null;
      }
      lastY = y;
    }
    if (cur && cur.text.trim()) lines.push(cur);
  }
  await doc.destroy();
  // drop running headers/footers (same text on 3+ pages) and bare page numbers
  const pagesByText = new Map<string, Set<number>>();
  for (const l of lines) {
    const k = l.text.trim().replace(/\d+/g, '#');
    if (!pagesByText.has(k)) pagesByText.set(k, new Set());
    pagesByText.get(k)!.add(l.page);
  }
  return lines.filter((l) => {
    const t = l.text.trim();
    if (/^\d{1,4}$/.test(t)) return false;
    return (pagesByText.get(t.replace(/\d+/g, '#'))?.size || 0) < 3 || t.length > 120;
  });
}

function joinLines(lines: string[]): string {
  let out = '';
  for (const l of lines) {
    const t = l.trim();
    if (!t) continue;
    if (out.endsWith('-') && /^[a-z]/.test(t)) out = out.slice(0, -1) + t;
    else out += (out ? ' ' : '') + t;
  }
  return out.replace(/\s+/g, ' ');
}

const REF_HEADING = /^\s*(?:\d+\.?\s*|[A-Z]\.?\s+)?(references|bibliography|works cited|literature cited)\s*$/i;

export async function parsePdf(file: string): Promise<ParsedPdf> {
  const lines = await pdfLines(file);
  let refIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (REF_HEADING.test(lines[i].text)) {
      refIdx = i;
      break;
    }
  }
  const bodyLines = refIdx >= 0 ? lines.slice(0, refIdx) : lines;
  const refLines = refIdx >= 0 ? lines.slice(refIdx + 1) : [];
  const title = lines.slice(0, 6).find((l) => l.text.trim().length > 15)?.text.trim() || 'Untitled paper';
  return { title, body: joinLines(bodyLines.map((l) => l.text)), bibliography: parseBibliography(refLines) };
}

/** Parse bibliography lines into entries (numeric "[12]" / "12." or author-year with hanging indent). */
export function parseBibliography(lines: Line[]): BibEntry[] {
  const entries: string[] = [];
  const numericStart = /^\s*\[(\d{1,3})\]\s*/;
  const numberedStart = /^\s*(\d{1,3})\.\s+[A-Z]/;
  const numericCount = lines.filter((l) => numericStart.test(l.text)).length;
  const numberedCount = lines.filter((l) => numberedStart.test(l.text)).length;
  if (numericCount >= 3 || numberedCount >= 5) {
    const re = numericCount >= 3 ? numericStart : numberedStart;
    let cur = '';
    for (const l of lines) {
      if (re.test(l.text)) {
        if (cur) entries.push(cur);
        cur = l.text;
      } else if (cur) cur = joinLines([cur, l.text]);
    }
    if (cur) entries.push(cur);
    return entries
      .map((raw) => {
        const m = raw.match(/^\s*\[?(\d{1,3})[\].]\s*/);
        return { key: m ? m[1] : '', raw: raw.replace(/^\s*\[?\d{1,3}[\].]\s*/, '').trim(), year: raw.match(/\b(19|20)\d{2}\b/)?.[0] };
      })
      .filter((e) => e.key);
  }
  // Author-year: an entry starts at the column's left margin (continuations are indented),
  // or after a line ending in a period when there's no hanging indent.
  const byPage = new Map<string, number>();
  for (const l of lines) {
    const col = `${l.page}:${l.x > 300 ? 1 : 0}`;
    byPage.set(col, Math.min(byPage.get(col) ?? Infinity, l.x));
  }
  let cur = '';
  let prev = '';
  for (const l of lines) {
    const margin = byPage.get(`${l.page}:${l.x > 300 ? 1 : 0}`)!;
    const atMargin = Math.abs(l.x - margin) < 3;
    const looksStart = /^[A-Z][^\s]*/.test(l.text.trim()) && /[.)]$/.test(prev.trim());
    if (cur && atMargin && (looksStart || /^[A-Z]/.test(l.text.trim()))) {
      entries.push(cur);
      cur = l.text;
    } else cur = cur ? joinLines([cur, l.text]) : l.text;
    prev = l.text;
  }
  if (cur) entries.push(cur);
  return entries
    .filter((raw) => raw.length > 30 && /\b(19|20)\d{2}\b/.test(raw))
    .map((raw, i) => {
      const year = raw.match(/\b(?:19|20)\d{2}[a-z]?\b/)?.[0];
      const head = raw.split(/[.,]/)[0].trim().split(/\s+/);
      // "Smith, J." -> Smith ; "John Smith and ..." -> Smith
      const surname = raw.includes(',') && raw.indexOf(',') < 25 ? head[0] : head[head.length - 1];
      return { key: `ay${i}`, raw: raw.trim(), surname, year };
    });
}

// ---------- citation markers ----------

export interface Marker {
  kind: 'numeric' | 'author-year';
  keys: string[]; // numeric keys or "surname|year"
  text: string;
}

export function findMarkers(text: string): Marker[] {
  const out: Marker[] = [];
  for (const m of text.matchAll(/\[(\d{1,3}(?:\s*[,–\-]\s*\d{1,3})*)\]/g)) {
    const keys: string[] = [];
    for (const part of m[1].split(',')) {
      const [a, b] = part.split(/[–-]/).map((s) => parseInt(s.trim(), 10));
      if (b && b > a && b - a < 30) for (let k = a; k <= b; k++) keys.push(String(k));
      else if (!isNaN(a)) keys.push(String(a));
    }
    out.push({ kind: 'numeric', keys, text: m[0] });
  }
  // parenthetical: (Smith et al., 2020; Doe and Roe 2019a)
  for (const m of text.matchAll(/\(([^()]*?(?:19|20)\d{2}[a-z]?[^()]*?)\)/g)) {
    const keys: string[] = [];
    for (const seg of m[1].split(';')) {
      const sm = seg.match(/([A-Z][A-Za-z'’\-]+)[^;]*?((?:19|20)\d{2}[a-z]?)/);
      if (sm) keys.push(`${sm[1]}|${sm[2]}`);
    }
    if (keys.length) out.push({ kind: 'author-year', keys, text: m[0] });
  }
  // narrative: Smith et al. (2020)
  for (const m of text.matchAll(/([A-Z][A-Za-z'’\-]+)(?:\s+et al\.?|\s+(?:and|&)\s+[A-Z][A-Za-z'’\-]+)?\s*\(((?:19|20)\d{2}[a-z]?)\)/g))
    out.push({ kind: 'author-year', keys: [`${m[1]}|${m[2]}`], text: m[0] });
  return out;
}

/** Map markers to bibliography entries. */
export function resolveMarkers(markers: Marker[], bib: BibEntry[]): BibEntry[] {
  const found = new Map<string, BibEntry>();
  for (const mk of markers) {
    for (const k of mk.keys) {
      let e: BibEntry | undefined;
      if (mk.kind === 'numeric') e = bib.find((b) => b.key === k);
      else {
        const [surname, year] = k.split('|');
        e = bib.find(
          (b) => b.year?.slice(0, 4) === year.slice(0, 4) && b.raw.slice(0, 120).toLowerCase().includes(surname.toLowerCase()),
        );
      }
      if (e) found.set(e.key, e);
    }
  }
  return [...found.values()];
}

const ABBR = /\b(et al|e\.g|i\.e|cf|Fig|Figs|Eq|Sec|vs|al|approx|resp|Ref|Refs|No|Vol)\./g;

export function splitSentences(text: string): string[] {
  const protectedText = text.replace(ABBR, (m) => m.replace(/\./g, '§'));
  return protectedText
    .split(/(?<=[.!?])\s+(?=[A-Z[(])/)
    .map((s) => s.replace(/§/g, '.').trim())
    .filter((s) => s.length >= 40 && s.length <= 800);
}

/** tool_4 extract: citing sentences from one source document. */
export function extractCitationContexts(source: Work, parsed: ParsedPdf): CitationContext[] {
  const out: CitationContext[] = [];
  splitSentences(parsed.body).forEach((s, i) => {
    const markers = findMarkers(s);
    if (!markers.length) return;
    const cited = resolveMarkers(markers, parsed.bibliography);
    if (!cited.length) return;
    out.push({ id: `${source.id}-s${i}`, text: s, sourceWork: source, cited: cited.map(({ work: _w, ...b }) => b) });
  });
  return out;
}
