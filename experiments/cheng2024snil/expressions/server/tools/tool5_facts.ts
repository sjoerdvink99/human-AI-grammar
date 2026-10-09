// tool_5 extract: episode_descriptions* + event_sequences* + selected_stats -> data_facts*
// tool_5 execute: data_facts* + event sequences + selected_stats (+ chart_settings) -> chart_tables*
// tool_5 extract (process 3): event_selection_1 + events_1 + news_1 -> event_detail_1
import { STAT_LABEL, type BoxScoreRow, type ChartKind, type ChartTable, type DataFact, type EventDetail, type GameEvent, type News, type StatKey } from '../../shared/types.ts';
import { STAT_WORDS } from './tool2_decompose.ts';
import { eventValue } from './tool4_story.ts';

const TREND = /\b(over the|grew|built|run|stretch|climb\w*|pulled away|surge\w*|steadily|kept|momentum|as the|throughout|piled|mounted|rose|extend\w*)\b/i;
const COMPARE = /\b(vs\.?|versus|than|outscor\w*|outpac\w*|compared|edge\w*|head[- ]to[- ]head|matched|while|both|gap|against)\b/i;
const PROPORTION = /\b(share|split|percent|%|portion|of the team'?s|of his team'?s|accounted|half of|majority)\b/i;
const GAME_SCOPE = /\b(game|night|overall|total|finished|final|whole|all game|ended)\b/i;

// Specific measures win over generic ones ("three-pointers" before "points").
const MEASURE_PRIORITY: StatKey[] = ['TPM', 'FTM', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'FGM', 'PTS'];

function subjectsIn(text: string, stats: BoxScoreRow[]): string[] {
  const lc = text.toLowerCase();
  return stats.map((s) => s.player).filter((name) => {
    if (name.length <= 4) return new RegExp(`\\b${name}\\b`).test(text); // team abbreviation rows
    return name.toLowerCase().split(' ').some((part) => part.length > 2 && lc.includes(part));
  });
}

/** tool_5 extract (data facts from episode descriptions) */
export function extractFacts(descriptions: string[], sequences: GameEvent[][], stats: BoxScoreRow[]): DataFact[] {
  return descriptions.map((d, episode) => {
    let subjects = subjectsIn(d, stats);
    if (!subjects.length) subjects = stats.slice(0, 1).map((s) => s.player);
    const seq = sequences[episode] ?? [];
    // Among the measures the description mentions, prefer one that has data in this episode.
    const mentioned = MEASURE_PRIORITY.filter((k) => STAT_WORDS[k].test(d));
    const hasData = (k: StatKey) => seq.some((e) => subjects.some((s) => matches(e, s)) && eventValue(e, k) > 0);
    const measure: StatKey = mentioned.find(hasData) ?? mentioned[0] ?? 'PTS';
    const kind: DataFact['kind'] = PROPORTION.test(d) ? 'proportion' : subjects.length > 1 ? 'comparison'
      : TREND.test(d) ? 'trend' : COMPARE.test(d) ? 'comparison' : 'value';
    const range: [number, number] = seq.length ? [seq[0].gameSec, seq[seq.length - 1].gameSec] : [0, 2880];
    return { episode, kind, subjects, measure, scope: GAME_SCOPE.test(d) && kind !== 'trend' ? 'game' : 'episode', gameSecRange: range };
  });
}

const fmtTime = (sec: number) => {
  const q = Math.min(4, Math.floor(sec / 720) + 1);
  const rem = q * 720 - sec;
  return `Q${q} ${Math.floor(rem / 60)}:${String(Math.floor(rem % 60)).padStart(2, '0')}`;
};

const matches = (e: GameEvent, subject: string) => e.player === subject || e.team === subject;

export const defaultChartKind = (f: DataFact): ChartKind =>
  f.kind === 'trend' ? 'line' : f.kind === 'proportion' ? 'pie' : f.kind === 'value' ? 'number' : 'bar';

/** tool_5 execute: compute one chart table per data fact */
export function executeFacts(facts: DataFact[], sequences: GameEvent[][], stats: BoxScoreRow[], kinds: (ChartKind | undefined)[] = []): ChartTable[] {
  return facts.map((f, i) => executeFact(f, sequences[i] ?? [], stats, kinds[i]));
}

export function executeFact(f: DataFact, seq: GameEvent[], stats: BoxScoreRow[], kindOverride?: ChartKind): ChartTable {
  const kind = kindOverride ?? defaultChartKind(f);
  const label = STAT_LABEL[f.measure];
  const inRange = seq.filter((e) => e.gameSec >= f.gameSecRange[0] && e.gameSec <= f.gameSecRange[1]);
  const total = (subject: string) => f.scope === 'game'
    ? (stats.find((s) => s.player === subject)?.[f.measure] ?? 0)
    : inRange.filter((e) => matches(e, subject)).reduce((a, e) => a + eventValue(e, f.measure), 0);

  if (kind === 'line') {
    const cum: Record<string, number> = Object.fromEntries(f.subjects.map((s) => [s, 0]));
    const rows: (string | number)[][] = [[fmtTime(f.gameSecRange[0]), ...f.subjects.map(() => 0)]];
    for (const e of inRange) {
      const s = f.subjects.find((x) => matches(e, x));
      const v = s ? eventValue(e, f.measure) : 0;
      if (!s || !v) continue;
      cum[s] += v;
      rows.push([fmtTime(e.gameSec), ...f.subjects.map((x) => cum[x])]);
    }
    return { episode: f.episode, kind, columns: ['time', ...f.subjects], rows, title: `Cumulative ${label}` };
  }
  if (kind === 'pie' && f.kind === 'proportion') {
    const players = stats.filter((s) => s.player.length > 4);
    const rows = players.map((s) => [s.player, f.scope === 'game' ? s[f.measure] : inRange.filter((e) => e.player === s.player).reduce((a, e) => a + eventValue(e, f.measure), 0)]);
    return { episode: f.episode, kind, columns: ['subject', f.measure], rows: rows.filter((r) => Number(r[1]) > 0), title: `Share of ${label}` };
  }
  const rows = f.subjects.map((s) => [s, total(s)]);
  return { episode: f.episode, kind, columns: ['subject', f.measure], rows, title: `${f.scope === 'game' ? 'Game' : 'Stretch'} ${label}` };
}

/** tool_5 extract (process 3): details for the event a user selected in the game flow */
export function extractEventDetail(eventId: number, events: GameEvent[], news: News | null): EventDetail {
  const event = events.find((e) => e.id === eventId);
  if (!event) throw new Error(`no event ${eventId}`);
  const upTo = events.filter((e) => e.id <= eventId && e.player === event.player);
  const playerToDate: Partial<Record<StatKey, number>> = {};
  for (const k of ['PTS', 'REB', 'AST', 'TPM', 'STL', 'BLK', 'TOV'] as StatKey[]) playerToDate[k] = upTo.reduce((a, e) => a + eventValue(e, k), 0);
  return {
    event,
    margin: event.homeScore - event.awayScore,
    playerToDate,
    clip: { id: `event-${eventId}`, sourceClipId: `q${event.period}`, videoStart: event.videoSec - 3, videoEnd: event.videoSec + 3, eventIds: [eventId] },
    inNews: news ? news.episodes.filter((ep) => ep.clip.eventIds.includes(eventId) || ep.events.some((e) => e.id === eventId)).map((ep) => ep.index) : [],
  };
}
