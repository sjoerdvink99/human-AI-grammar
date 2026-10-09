// tool_4: conversation analytics (deterministic).
import type { ConvEvent, RunMetrics, SavedRun, TranscriptEntry } from '../types';

const STOP = new Set(
  'a an the and or but if so to of in on at for with from by as is are was were be been being it its this that these those i you he she we they me him her us them my your our their mine yours what which who whom when where why how not no yes do does did have has had just very really also too can could would should will shall may might must there here then than about into over more most some any all each every one two lot lots like well okay ok oh um uh let lets let\'s i\'m you\'re we\'re it\'s that\'s don\'t can\'t think know get got going go see make sure right yeah'.split(
    ' ',
  ),
);

const POS = new Set(
  'good great love like nice happy glad excellent wonderful amazing agree yes exciting excited fantastic awesome helpful interesting enjoy enjoyed best better beautiful fun brilliant perfect thanks thank appreciate fair positive success successful win opportunity hope hopeful delighted impressive valuable promising strong clear easy welcome support'.split(
    ' ',
  ),
);
const NEG = new Set(
  'bad terrible hate dislike sad angry worry worried concern concerned problem problems issue issues wrong disagree no not never difficult hard risk risky fail failure poor worse worst awful boring confusing confused unfair negative frustrating frustrated annoying doubt doubtful costly expensive unclear weak loss lose struggle dip drop'.split(
    ' ',
  ),
);

export const tokenize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Lexicon sentiment in [-1, 1]. */
export function sentiment(text: string): number {
  const toks = tokenize(text);
  let s = 0;
  let hits = 0;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    const negated = i > 0 && ['not', "don't", 'never', 'no', "isn't", "wasn't"].includes(toks[i - 1]);
    if (POS.has(w)) {
      s += negated ? -1 : 1;
      hits++;
    } else if (NEG.has(w) && w !== 'not' && w !== 'no') {
      s += negated ? 0.5 : -1;
      hits++;
    }
  }
  return hits ? Math.max(-1, Math.min(1, s / Math.sqrt(hits * 2 + 1))) : 0;
}

function bag(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of tokenize(text)) {
    if (STOP.has(w) || w.length < 3) continue;
    const stem = w.replace(/(ing|ed|es|s)$/, '');
    m.set(stem, (m.get(stem) ?? 0) + 1);
  }
  return m;
}

export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  a.forEach((v, k) => {
    na += v * v;
    dot += v * (b.get(k) ?? 0);
  });
  b.forEach((v) => (nb += v * v));
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const spoken = (t: TranscriptEntry[]) => t.filter((e) => e.kind !== 'system');
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Coherence of each turn with the preceding three turns. */
function coherence(t: TranscriptEntry[]) {
  const sp = spoken(t);
  return sp.map((e, i) => {
    if (i === 0) return { t: e.t, value: 1, entryId: e.id };
    const ctx = new Map<string, number>();
    sp.slice(Math.max(0, i - 3), i).forEach((p) => bag(p.text).forEach((v, k) => ctx.set(k, (ctx.get(k) ?? 0) + v)));
    return { t: e.t, value: Math.min(1, cosine(bag(e.text), ctx) * 2), entryId: e.id };
  });
}

/** [tool_4 extract] transcript → events */
export function extractEvents(run: SavedRun): ConvEvent[] {
  const events: ConvEvent[] = [];
  const sp = spoken(run.transcript);
  const lengths = sp.map((e) => words(e.text)).sort((a, b) => a - b);
  const median = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const coh = new Map(coherence(run.transcript).map((c) => [c.entryId, c.value]));
  let firstInSnippet = true;
  for (const e of run.transcript) {
    if (e.kind === 'system') {
      if (e.snippetId) {
        events.push({ type: 'snippet_start', entryId: e.id, t: e.t, speakerId: 'system', detail: e.text });
        firstInSnippet = true;
      }
      continue;
    }
    const w = words(e.text);
    if (e.kind === 'intervention' || e.kind === 'autonomous')
      events.push({ type: 'interjection', entryId: e.id, t: e.t, speakerId: e.speakerId, detail: `${e.speakerName} interjected${e.intent ? ` (${e.intent.replace('_', ' ')})` : ''}` });
    if (e.text.includes('?')) events.push({ type: 'question', entryId: e.id, t: e.t, speakerId: e.speakerId, detail: `${e.speakerName} asked a question` });
    const c = coh.get(e.id) ?? 1;
    if (!firstInSnippet && (e.intent === 'topic_shift' || c < 0.06))
      events.push({ type: 'topic_shift', entryId: e.id, t: e.t, speakerId: e.speakerId, detail: `Low overlap with preceding turns (${c.toFixed(2)})` });
    if (median > 0 && w > Math.max(40, median * 2)) events.push({ type: 'long_turn', entryId: e.id, t: e.t, speakerId: e.speakerId, detail: `${w} words (median ${median})` });
    if (w <= 3) events.push({ type: 'short_reply', entryId: e.id, t: e.t, speakerId: e.speakerId, detail: `${w} words` });
    firstInSnippet = false;
  }
  return events;
}

/** [tool_4 evaluate] transcript + events → metrics */
export function computeMetrics(run: SavedRun, events: ConvEvent[]): RunMetrics {
  const sp = spoken(run.transcript);
  const ids = [...new Set(sp.map((e) => e.speakerId))];
  const totalMs = sp.reduce((a, e) => a + e.durationMs, 0) || 1;
  const perSpeaker = ids.map((id) => {
    const mine = sp.filter((e) => e.speakerId === id);
    const ms = mine.reduce((a, e) => a + e.durationMs, 0);
    return {
      id,
      name: mine[0].speakerName,
      turns: mine.length,
      words: mine.reduce((a, e) => a + words(e.text), 0),
      speakingMs: ms,
      share: ms / totalMs,
      sentiment: mine.reduce((a, e) => a + sentiment(e.text), 0) / mine.length,
    };
  });
  const H = -perSpeaker.reduce((a, s) => a + (s.share > 0 ? s.share * Math.log(s.share) : 0), 0);
  const balance = perSpeaker.length > 1 ? H / Math.log(perSpeaker.length) : perSpeaker.length === 1 ? 0 : 0;
  const sentimentSeries = sp.map((e) => ({ t: e.t, value: sentiment(e.text), entryId: e.id }));
  const coherenceSeries = coherence(run.transcript).slice(1);
  const eventCounts = { question: 0, topic_shift: 0, interjection: 0, long_turn: 0, short_reply: 0, snippet_start: 0 } as RunMetrics['eventCounts'];
  events.forEach((e) => eventCounts[e.type]++);
  const last = run.transcript[run.transcript.length - 1];
  return {
    runId: run.id,
    turns: sp.length,
    durationMs: last ? last.t + last.durationMs : 0,
    perSpeaker,
    participationBalance: balance,
    sentimentSeries,
    meanSentiment: sentimentSeries.length ? sentimentSeries.reduce((a, s) => a + s.value, 0) / sentimentSeries.length : 0,
    coherenceSeries,
    topicCoherence: coherenceSeries.length ? coherenceSeries.reduce((a, s) => a + s.value, 0) / coherenceSeries.length : 1,
    eventCounts,
  };
}

export function analyzeRun(run: SavedRun) {
  const events = extractEvents(run);
  return { run, events, metrics: computeMetrics(run, events) };
}
export type RunAnalysis = ReturnType<typeof analyzeRun>;

export const fmtMs = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
