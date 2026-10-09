// Deterministic text processing shared by the corpus tools.

const STOP = new Set(`a about above after again against all also although am an and any are as at be because been before
being below between both but by can could did do does doing down during each either else even ever every few for from
further had has have having he her here hers him his how however i if in into is it its itself just less like made make
many may me might more most much must my no nor not now of off often on once one only or other our out over own per
rather same several she should since so some such than that the their them then there these they this those though
through thus to too two under until up upon us use used uses using very via was we well were what when where whether
which while who whom whose why will with within without would yet you your three four five first second new way ways
instead another around across among cannot still often single large small long term high low lower higher larger
include includes including mean means part parts help helps allow allows make makes require requires required need
needs needed work works provide provides create creates reduce reduces called set sets day days year years`.split(/\s+/));

const KEEP_S = new Set(['species', 'series', 'gas', 'bus', 'lens', 'news', 'mathematics', 'physics', 'biomass', 'grass', 'glass', 'stress', 'process', 'access', 'loss', 'canopies']);

export function normWord(w: string): string {
  const x = w.toLowerCase();
  if (KEEP_S.has(x)) return x === 'canopies' ? 'canopy' : x;
  if (x.length > 4 && x.endsWith('ies')) return x.slice(0, -3) + 'y';
  if (x.length > 4 && x.endsWith('sses')) return x.slice(0, -2);
  if (x.length > 3 && x.endsWith('s') && !/(ss|us|is)$/.test(x)) return x.slice(0, -1);
  return x;
}

export function isStop(w: string): boolean { return STOP.has(w.toLowerCase()); }

export interface Token { raw: string; norm: string; start: number; end: number; stop: boolean }

export function tokenize(text: string, offset = 0): Token[] {
  const out: Token[] = [];
  const re = /[A-Za-z][A-Za-z'-]*[A-Za-z]|[A-Za-z]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const stop = raw.length < 3 || isStop(raw);
    out.push({ raw, norm: normWord(raw), start: offset + m.index, end: offset + m.index + raw.length, stop });
  }
  return out;
}

export interface Sentence { start: number; end: number; text: string }

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const re = /[^.!?]+[.!?]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const s = m[0];
    const lead = s.length - s.trimStart().length;
    const t = s.trim();
    if (t.length < 3) continue;
    out.push({ start: m.index + lead, end: m.index + lead + t.length, text: t });
  }
  return out;
}

export interface Phrase { key: string; surface: string; n: number; start: number; end: number }

/** Candidate phrases: runs of 1–3 consecutive non-stopword tokens (no crossing stopwords). */
export function phrases(text: string, offset = 0, maxN = 3): Phrase[] {
  const toks = tokenize(text, offset);
  const out: Phrase[] = [];
  for (let i = 0; i < toks.length; i++) {
    for (let n = 1; n <= maxN && i + n <= toks.length; n++) {
      const run = toks.slice(i, i + n);
      if (run.some((t) => t.stop)) break;
      // reject gaps containing punctuation (e.g. across commas)
      const between = text.slice(run[0].start - offset, run[n - 1].end - offset);
      if (/[,;:()."!?]/.test(between)) break;
      out.push({
        key: run.map((t) => t.norm).join(' '),
        surface: between.toLowerCase(),
        n,
        start: run[0].start,
        end: run[n - 1].end,
      });
    }
  }
  return out;
}

/** Normalize an arbitrary phrase (e.g. a renamed board node) to a phrase key. */
export function phraseKey(s: string): string {
  return tokenize(s).filter((t) => !t.stop).map((t) => t.norm).join(' ');
}
