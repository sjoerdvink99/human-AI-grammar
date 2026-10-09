// tool_5 compose: episode parts -> news (artifact multimodal) + episodes*
import type { AlignedClip, ChartSettings, ChartSpec, ChartTable, DataFact, Episode, GameEvent, News, Task, Topic } from '../../shared/types.ts';
import { ungroundedNumbers } from '../models/model3_writer.ts';

export interface EpisodeParts {
  titles: string[];
  descriptions: string[];
  texts: string[];
  clips: AlignedClip[];
  charts: ChartSpec[];
  facts: DataFact[];
  tables: ChartTable[];
  settings: ChartSettings[];
  sequences: GameEvent[][];
}

export function buildEpisodes(p: EpisodeParts): Episode[] {
  return p.titles.map((title, i) => {
    const chart = p.charts[i];
    const events = p.sequences[i] ?? [];
    const warnings: string[] = [];
    const bad = ungroundedNumbers(p.texts[i], chart, events);
    if (bad.length) warnings.push(`Narration numbers not found in data: ${bad.join(', ')}`);
    if (!chart.series.some((s) => s.points.some((pt) => pt.y > 0))) warnings.push('Chart has no non-zero values for this fact');
    return {
      id: `ep${i + 1}`, index: i, title, description: p.descriptions[i], text: p.texts[i],
      clip: p.clips[i], chart, fact: p.facts[i], table: p.tables[i], settings: p.settings[i] ?? { episode: i }, events, warnings,
    };
  });
}

export function composeNews(version: string, base: { storyId: string; gameId: string; insight: string; topic: Topic; task: Task; headline: string }, episodes: Episode[]): News {
  return { version, ...base, episodes: episodes.map((e) => ({ ...e, warnings: [...e.warnings] })), createdAt: new Date().toISOString() };
}
