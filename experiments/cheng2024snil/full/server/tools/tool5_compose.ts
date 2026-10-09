// tool_5 compose — story editing module: assembles the multimodal news from its episodes.
// Used at the end of process 2 (news), 4 (reordered_news), 5 (episode_revised_news) and 6 (chart_customized_news).
import type { Episode, GameMetadata, News } from '../../shared/types.ts';

export function headlineFor(meta: GameMetadata): string {
  const homeWon = meta.finalHome > meta.finalAway;
  const w = homeWon ? meta.home : meta.away, l = homeWon ? meta.away : meta.home;
  const ws = Math.max(meta.finalHome, meta.finalAway), ls = Math.min(meta.finalHome, meta.finalAway);
  const ot = meta.periods.length > 4 ? ` in ${meta.periods.length > 5 ? meta.periods.length - 4 + 'OT' : 'overtime'}` : '';
  return `${w.city} ${w.name} ${ws}, ${l.city} ${l.name} ${ls}${ot}`;
}

export function composeNews(prev: News | null, base: { storyId: string; gameId: string; insight: string; meta: GameMetadata }, episodes: Record<string, Episode>, order: string[], change: string): News {
  const valid = order.filter((id) => episodes[id]);
  return {
    storyId: base.storyId,
    version: (prev?.version ?? 0) + 1,
    headline: headlineFor(base.meta),
    dek: base.insight,
    gameId: base.gameId,
    insight: base.insight,
    order: valid,
    episodes,
    updatedAt: new Date().toISOString(),
    lastChange: change,
  };
}
