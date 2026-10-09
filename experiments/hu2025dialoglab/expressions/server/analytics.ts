// tool_4: extract events from transcripts and evaluate them into metrics (processes 6 and 8),
// plus the model step of process 7.
import type { Metrics, Run, RunEvent, SpeakerStat, TurnKind } from '../shared/types.ts';
import { callModel } from './model.ts';

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** tool_4 extract: transcript -> events (label record)* */
export function extractEvents(run: Run): RunEvent[] {
  const turns = run.transcript.filter((t) => t.kind !== 'system');
  return turns.map((t, i) => ({
    runId: run.id,
    index: i,
    type: t.kind,
    speakerId: t.speakerId,
    speakerName: t.speakerName,
    words: words(t.text),
    ts: t.ts,
    gapMs: i === 0 ? 0 : t.ts - turns[i - 1].ts,
    snippetId: t.snippetId,
  }));
}

/** tool_4 evaluate: events -> metrics (evaluation record) */
export function computeMetrics(runs: Run[], events: RunEvent[]): Metrics {
  const totalTurns = events.length;
  const totalWords = events.reduce((a, e) => a + e.words, 0);
  const bySpeaker = new Map<string, SpeakerStat>();
  for (const e of events) {
    const s = bySpeaker.get(e.speakerId) ?? { speakerId: e.speakerId, speakerName: e.speakerName, turns: 0, words: 0, share: 0 };
    s.turns += 1;
    s.words += e.words;
    bySpeaker.set(e.speakerId, s);
  }
  const speakers = [...bySpeaker.values()]
    .map((s) => ({ ...s, share: totalWords ? s.words / totalWords : 0 }))
    .sort((a, b) => b.turns - a.turns);
  const kinds: Record<TurnKind, number> = { agent: 0, human: 0, impromptu: 0, autonomous: 0, system: 0 };
  for (const e of events) kinds[e.type] += 1;
  const snippetMap = new Map<string, number>();
  for (const e of events) snippetMap.set(e.snippetId, (snippetMap.get(e.snippetId) ?? 0) + 1);
  const gaps = events.filter((e) => e.index > 0).map((e) => e.gapMs);
  const durationSec = runs.reduce((a, r) => {
    const last = r.transcript[r.transcript.length - 1]?.ts ?? r.startedAt;
    return a + ((r.endedAt ?? last) - r.startedAt) / 1000;
  }, 0);
  const agentShares = speakers.filter((s) => s.speakerId !== 'human').map((s) => s.turns);
  const agentBalance = balance(agentShares);
  return {
    runIds: runs.map((r) => r.id),
    totalTurns,
    totalWords,
    avgWordsPerTurn: totalTurns ? totalWords / totalTurns : 0,
    durationSec: Math.round(durationSec),
    humanWordShare: bySpeaker.get('human') ? bySpeaker.get('human')!.words / (totalWords || 1) : 0,
    avgGapSec: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length / 1000 : 0,
    speakers,
    kinds,
    snippetsVisited: [...snippetMap.entries()].map(([snippetId, turns]) => ({ snippetId, turns })),
    perRun: runs.map((r) => {
      const ev = events.filter((e) => e.runId === r.id);
      const last = r.transcript[r.transcript.length - 1]?.ts ?? r.startedAt;
      return {
        runId: r.id,
        label: `${r.designName} · ${new Date(r.startedAt).toLocaleString()}${r.mode === 'test' ? ' (test)' : ''}`,
        turns: ev.length,
        humanTurns: ev.filter((e) => e.speakerId === 'human').length,
        interventions: ev.filter((e) => e.type === 'impromptu' || e.type === 'autonomous').length,
        durationSec: Math.round(((r.endedAt ?? last) - r.startedAt) / 1000),
      };
    }),
    agentBalance,
  };
}

/** 1 - Gini coefficient of agent turn counts (1 = everyone spoke equally). */
export function balance(xs: number[]): number {
  if (xs.length < 2) return 1;
  const sum = xs.reduce((a, b) => a + b, 0);
  if (!sum) return 1;
  let diff = 0;
  for (const a of xs) for (const b of xs) diff += Math.abs(a - b);
  const gini = diff / (2 * xs.length * sum);
  return Math.max(0, 1 - gini * (xs.length / (xs.length - 1)));
}

/** Process 7: selected_runs + metrics + analysis_question -> [model generate] -> analysis_answer */
export async function answerAnalysisQuestion(runs: Run[], metrics: Metrics, question: string): Promise<string> {
  const budget = Math.floor(40000 / Math.max(1, runs.length));
  const transcripts = runs
    .map((r) => {
      const body = r.transcript
        .map((t) => (t.kind === 'system' ? `[${t.text}]` : `${t.speakerName}${t.kind !== 'agent' && t.kind !== 'human' ? ` <${t.kind}>` : ''}: ${t.text}`))
        .join('\n');
      return `=== RUN ${r.id} (${r.designName}, ${r.mode}) ===\n${body.length > budget ? body.slice(-budget) : body}`;
    })
    .join('\n\n');
  return callModel<string>({
    label: 'analysis_answer',
    system:
      'You are an analyst of multi-party conversations between virtual agents and humans. Answer the question using only the transcripts and metrics given. ' +
      'Be concrete: cite run ids, speakers and short quotes. Keep it under 250 words. Plain text, short paragraphs or "- " bullets.',
    prompt: `METRICS (JSON):\n${JSON.stringify({ ...metrics, perRun: metrics.perRun }, null, 1)}\n\nTRANSCRIPTS:\n${transcripts}\n\nQUESTION: ${question}`,
  });
}
