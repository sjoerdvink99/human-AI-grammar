// tool_5 translate: chart_tables* (+ chart_settings) -> charts*   and   events_1 -> gameflow_1
import { STAT_LABEL, type ChartSettings, type ChartSpec, type ChartTable, type GameEvent, type GameFlowPoint, type StatKey } from '../../shared/types.ts';

export const PALETTE = ['#2563eb', '#e4572e', '#17a589', '#f2a541', '#8e5ad6', '#6b7280'];

export function translateChart(t: ChartTable, settings: ChartSettings = { episode: t.episode }): ChartSpec {
  const measure = (t.columns[t.columns.length - 1] in STAT_LABEL ? STAT_LABEL[t.columns[t.columns.length - 1] as StatKey] : 'value');
  const base = settings.color ?? PALETTE[0];
  const colorFor = (i: number, name: string) => (settings.highlight && name === settings.highlight ? '#e4572e' : i === 0 ? base : PALETTE[i % PALETTE.length]);
  let series: ChartSpec['series'];
  if (t.kind === 'line') {
    series = t.columns.slice(1).map((name, ci) => ({ name, color: colorFor(ci, name), points: t.rows.map((r) => ({ x: String(r[0]), y: Number(r[ci + 1]) })) }));
  } else {
    // bar / number / pie: one series, one point per subject
    series = [{ name: measure, color: base, points: t.rows.map((r) => ({ x: String(r[0]), y: Number(r[1]) })) }];
  }
  return {
    episode: t.episode, kind: t.kind, title: t.title, xLabel: t.columns[0],
    yLabel: t.kind === 'line' ? `cumulative ${t.title.replace(/^Cumulative /, '')}` : measure,
    series, showLabels: settings.showLabels ?? true, highlight: settings.highlight,
  };
}

export const translateCharts = (tables: ChartTable[], settings: ChartSettings[] = []): ChartSpec[] =>
  tables.map((t, i) => translateChart(t, settings[i]));

/** gameflow_1: score margin (home − away) after every scoring event */
export function translateGameflow(events: GameEvent[]): GameFlowPoint[] {
  return events.filter((e) => e.points > 0).map((e) => ({
    eventId: e.id, gameSec: e.gameSec, margin: e.homeScore - e.awayScore, home: e.homeScore, away: e.awayScore, team: e.team,
    label: `Q${e.period} ${e.clock} · ${e.description}`,
  }));
}
