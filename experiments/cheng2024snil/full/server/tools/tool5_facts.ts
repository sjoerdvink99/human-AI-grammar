// tool_5 — rule-based data-fact interpretation.
//   [tool_5 extract]  deriveDataFact:  (episode_description) + (event_sequence) + (selected_stats) -> (data_fact)
//   [tool_5 execute]  buildChartTable: (data_fact) [+ (chart_settings)] -> (chart_table)
import { MEASURE_LABELS, type BoxScoreRow, type ChartTable, type ChartType, type DataFact, type EpisodeOutline, type FactType, type GameEvent, type Measure } from '../../shared/types.ts';
import { fmtTime } from './tool4_story.ts';

const MEASURE_WORDS: [RegExp, Measure][] = [
  [/\brebound/i, 'REB'],
  [/\bassist|dish|playmak/i, 'AST'],
  [/\bthree|3-point|3pt|from deep|beyond the arc|triples?\b|long range/i, 'FG3M'],
  [/\bsteal/i, 'STL'],
  [/\bblock|rejection/i, 'BLK'],
  [/\bturnover|giveaway/i, 'TOV'],
  [/\bfree throw|from the line|charity stripe/i, 'FTM'],
  [/\bfield goal|bucket/i, 'FGM'],
  [/\blead\b|margin|deficit|comeback|\brun\b|swing|pulled away|cut the|erased/i, 'SCORE_MARGIN'],
  [/\bpoint|scor|\bpts\b/i, 'PTS'],
];

function detectMeasure(text: string): Measure | null {
  let best: { pos: number; m: Measure } | null = null;
  for (const [re, m] of MEASURE_WORDS) {
    const r = re.exec(text);
    if (r && (!best || r.index < best.pos)) best = { pos: r.index, m };
  }
  return best?.m ?? null;
}

function detectFactType(text: string, nSubjects: number, measure: Measure): FactType {
  if (/\b(share|percent|%|accounted for|half of|portion|of (his|the) team'?s)\b/i.test(text)) return 'proportion';
  if (/\b(rank|ranked|second-most|third-most)\b/i.test(text)) return 'rank';
  if (/\b(most|best|highest|career|led all|game-high|record|top|biggest|largest)\b/i.test(text)) return 'extreme';
  if (measure === 'SCORE_MARGIN' || /\b(run|surge|stretch|over the|pulled away|rallied|comeback|climb|grew|built|trend)\b/i.test(text)) return 'trend';
  if (nSubjects >= 2 || /\b(vs\.?|versus|compared|outscored|outpaced|edge|than)\b/i.test(text)) return 'difference';
  return 'value';
}

function detectSubjects(text: string, stats: BoxScoreRow[], outline: EpisodeOutline): string[] {
  const lower = text.toLowerCase();
  const found: { id: string; pos: number }[] = [];
  for (const s of stats) {
    if (s.kind === 'player') {
      const last = s.name.split(' ').slice(-1)[0].toLowerCase();
      const pos = lower.indexOf(s.name.toLowerCase()) >= 0 ? lower.indexOf(s.name.toLowerCase()) : new RegExp(`\\b${last}\\b`).exec(lower)?.index ?? -1;
      if (pos >= 0) found.push({ id: s.id, pos });
    } else {
      const [city, ...rest] = s.name.split(' ');
      const nick = s.name.split(' ').slice(-1)[0];
      const keys = [s.name, s.id, nick, rest.length > 1 ? s.name.split(' ').slice(0, -1).join(' ') : city].map((k) => k.toLowerCase());
      const pos = Math.min(...keys.map((k) => { const m = new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).exec(lower); return m ? m.index : Infinity; }));
      if (pos !== Infinity) found.push({ id: s.id, pos });
    }
  }
  // compare like with like: players when any player is named, otherwise teams
  const kindOf = (id: string) => stats.find((s) => s.id === id)?.kind;
  const sorted = found.sort((a, b) => a.pos - b.pos).map((f) => f.id);
  const ids = sorted.some((id) => kindOf(id) === 'player') ? sorted.filter((id) => kindOf(id) === 'player') : sorted;
  if (ids.length) return [...new Set(ids)].slice(0, 4);
  return outline.focusPlayers.length ? outline.focusPlayers : outline.focusTeams;
}

const poss = (n: string) => (n.endsWith('s') ? `${n}'` : `${n}'s`);
const nameOf = (id: string, stats: BoxScoreRow[]) => stats.find((s) => s.id === id)?.name ?? id;

/** Value of a measure for a subject, from the box score (game scope) or from the episode's events. */
export function measureValue(measure: Measure, subject: string, scope: 'episode' | 'game', seq: GameEvent[], stats: BoxScoreRow[]): number {
  if (scope === 'game' && measure !== 'SCORE_MARGIN') {
    const row = stats.find((s) => s.id === subject);
    return row ? (row[measure] as number) : 0;
  }
  const isTeam = stats.find((s) => s.id === subject)?.kind === 'team';
  const mine = (e: GameEvent) => (isTeam ? e.team === subject : e.playerId === subject);
  switch (measure) {
    case 'PTS': return seq.filter(mine).reduce((a, e) => a + e.points, 0);
    case 'REB': return seq.filter((e) => mine(e) && e.type === 'rebound').length;
    case 'AST': return seq.filter((e) => e.type === 'shot_made' && (isTeam ? e.team === subject && !!e.assistId : e.assistId === subject)).length;
    case 'STL': return seq.filter((e) => mine(e) && e.type === 'steal').length;
    case 'BLK': return seq.filter((e) => mine(e) && e.type === 'block').length;
    case 'TOV': return seq.filter((e) => mine(e) && e.type === 'turnover').length;
    case 'FG3M': return seq.filter((e) => mine(e) && e.type === 'shot_made' && e.shotValue === 3).length;
    case 'FGM': return seq.filter((e) => mine(e) && e.type === 'shot_made').length;
    case 'FTM': return seq.filter((e) => mine(e) && e.type === 'free_throw_made').length;
    case 'SCORE_MARGIN': {
      if (!seq.length) return 0;
      const last = seq[seq.length - 1], first = seq[0];
      const homeSide = isHomeTeam(teamOf(subject, stats), seq, stats);
      const d = (last.scoreHome - last.scoreAway) - (first.scoreHome - first.scoreAway);
      return homeSide ? d : -d;
    }
  }
}

/** A player's margin is their team's margin. */
const teamOf = (id: string, stats: BoxScoreRow[]) => stats.find((s) => s.id === id)?.team ?? id;

function isHomeTeam(tricode: string, seq: GameEvent[], stats: BoxScoreRow[]): boolean {
  const row = stats.find((s) => s.kind === 'team' && s.id === tricode);
  if (row?.isHome !== undefined) return row.isHome;
  // fallback: the home team is whichever team's points move scoreHome
  for (let i = 1; i < seq.length; i++) {
    if (seq[i].team === tricode && seq[i].points > 0) return seq[i].scoreHome > seq[i - 1].scoreHome;
  }
  return true;
}

export function deriveDataFact(description: string, outline: EpisodeOutline, seq: GameEvent[], stats: BoxScoreRow[], override?: Partial<Pick<DataFact, 'type' | 'measure' | 'subjects' | 'scope'>>): DataFact {
  const scope0: 'episode' | 'game' = outline.span === 'Full game' ? 'game' : 'episode';
  const subjects = [...(override?.subjects?.length ? override.subjects : detectSubjects(description, stats, outline))];
  const measure = override?.measure ?? detectMeasure(description) ?? 'PTS';
  const type = override?.type ?? detectFactType(description, subjects.length, measure);
  const scope = override?.scope ?? scope0;
  const names = subjects.map((s) => nameOf(s, stats));
  const vals = subjects.map((s) => measureValue(measure, s, scope, seq, stats));
  const label = MEASURE_LABELS[measure];
  const where = scope === 'game' ? 'in the game' : `from ${outline.span}`;
  let value = vals.join(' vs ');
  let caption = '';
  switch (type) {
    case 'value':
      caption = `${names.join(' and ')} recorded ${vals.join(' and ')} ${label} ${where}.`;
      break;
    case 'difference': {
      if (subjects.length < 2) {
        const opp = stats.filter((s) => s.kind === stats.find((x) => x.id === subjects[0])?.kind && s.id !== subjects[0]).sort((a, b) => measureValue(measure, b.id, scope, seq, stats) - measureValue(measure, a.id, scope, seq, stats))[0];
        if (opp) { subjects.push(opp.id); names.push(opp.name); vals.push(measureValue(measure, opp.id, scope, seq, stats)); }
      }
      value = vals.join(' vs ');
      caption = `${names[0]} had ${vals[0]} ${label} to ${poss(names[1] ?? '—')} ${vals[1] ?? '—'} ${where} (difference ${Math.abs((vals[0] ?? 0) - (vals[1] ?? 0))}).`;
      break;
    }
    case 'trend':
      caption = measure === 'SCORE_MARGIN'
        ? `The margin moved by ${vals[0] >= 0 ? '+' : ''}${vals[0]} for ${names[0]} ${where}.`
        : `${names.join(' and ')} accumulated ${vals.join(' and ')} ${label} ${where}.`;
      break;
    case 'proportion': {
      const s0 = stats.find((s) => s.id === subjects[0]);
      const teamTotal = s0 ? measureValue(measure, s0.team, scope, seq, stats) : 0;
      const pct = teamTotal ? Math.round((vals[0] / teamTotal) * 100) : 0;
      value = `${pct}%`;
      caption = `${names[0]} accounted for ${pct}% of the team's ${label} ${where} (${vals[0]} of ${teamTotal}).`;
      break;
    }
    case 'extreme':
    case 'rank': {
      const s0 = stats.find((s) => s.id === subjects[0]);
      const pool = stats.filter((s) => s.kind === (s0?.kind ?? 'player'));
      const ranked = pool.map((s) => ({ s, v: measureValue(measure, s.id, scope, seq, stats) })).sort((a, b) => b.v - a.v);
      const rank = ranked.filter((r) => r.v > vals[0]).length + 1; // ties share a rank
      value = `#${rank} (${vals[0]})`;
      caption = rank === 1
        ? `${names[0]} ${ranked.filter((r) => r.v === vals[0]).length > 1 ? 'tied for the lead among' : 'led all'} ${s0?.kind === 'team' ? 'teams' : 'players listed'} with ${vals[0]} ${label} ${where}.`
        : `${names[0]} ranked #${rank} with ${vals[0]} ${label} ${where}; ${ranked[0]?.s.name} led with ${ranked[0]?.v}.`;
      break;
    }
  }
  return { type, measure, subjects, subjectNames: names, scope, value, caption };
}

export function defaultChartType(fact: DataFact): ChartType {
  switch (fact.type) {
    case 'trend': return 'line';
    case 'proportion': return 'pie';
    case 'value': return fact.subjects.length === 1 ? 'number' : 'bar';
    default: return 'bar';
  }
}

export function buildChartTable(fact: DataFact, seq: GameEvent[], stats: BoxScoreRow[], chartType: ChartType = defaultChartType(fact)): ChartTable {
  const label = MEASURE_LABELS[fact.measure];
  const title = `${label[0].toUpperCase()}${label.slice(1)} — ${fact.scope === 'game' ? 'full game' : 'this episode'}`;
  if (chartType === 'line') {
    // cumulative series over the episode's events
    const cols = ['time', ...fact.subjectNames];
    const rows: (string | number)[][] = [];
    const acc = fact.subjects.map(() => 0);
    const seqUse = seq.filter((e) => e.type !== 'period_start');
    const base = seqUse[0];
    for (const e of seqUse) {
      let changed = false;
      fact.subjects.forEach((s, i) => {
        if (fact.measure === 'SCORE_MARGIN') {
          const homeSide = isHomeTeam(teamOf(s, stats), seq, stats);
          const m = e.scoreHome - e.scoreAway;
          const v = homeSide ? m : -m;
          if (v !== acc[i]) changed = true;
          acc[i] = v;
        } else {
          const v = measureValue(fact.measure, s, 'episode', [e], stats);
          if (v) { acc[i] += v; changed = true; }
        }
      });
      if (changed || e === base) rows.push([fmtTime(e.elapsed), ...acc]);
    }
    if (fact.measure === 'SCORE_MARGIN') cols.splice(1, cols.length - 1, ...fact.subjectNames.map((n) => `${n} margin`));
    return { columns: cols, rows, chartType, title };
  }
  if (chartType === 'stacked_bar') {
    const periods = [...new Set(seq.map((e) => e.period))].sort();
    const cols = ['subject', ...periods.map((p) => (p <= 4 ? `Q${p}` : `OT${p - 4}`))];
    const rows = fact.subjects.map((s, i) => [fact.subjectNames[i], ...periods.map((p) => measureValue(fact.measure === 'SCORE_MARGIN' ? 'PTS' : fact.measure, s, 'episode', seq.filter((e) => e.period === p), stats))]);
    return { columns: cols, rows, chartType, title: `${title} by period` };
  }
  if (chartType === 'pie' || fact.type === 'proportion') {
    const s0 = stats.find((s) => s.id === fact.subjects[0]);
    const team = s0?.kind === 'player' ? s0.team : null;
    const rows: (string | number)[][] = fact.subjects.map((s, i) => [fact.subjectNames[i], measureValue(fact.measure, s, fact.scope, seq, stats)]);
    if (team && fact.subjects.length === 1) {
      const total = measureValue(fact.measure, team, fact.scope, seq, stats);
      rows.push([`Rest of ${team}`, Math.max(0, total - (rows[0][1] as number))]);
    }
    return { columns: ['subject', label], rows, chartType, title };
  }
  if (fact.type === 'extreme' || fact.type === 'rank') {
    const s0 = stats.find((s) => s.id === fact.subjects[0]);
    const pool = stats.filter((s) => s.kind === (s0?.kind ?? 'player'));
    const rows = pool.map((s) => [s.name, measureValue(fact.measure, s.id, fact.scope, seq, stats)] as (string | number)[]).sort((a, b) => (b[1] as number) - (a[1] as number)).slice(0, 8);
    return { columns: ['subject', label], rows, chartType, title };
  }
  const rows = fact.subjects.map((s, i) => [fact.subjectNames[i], measureValue(fact.measure, s, fact.scope, seq, stats)]);
  return { columns: ['subject', label], rows, chartType, title };
}
