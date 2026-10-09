// Process 3 tool steps (run in the browser so hovering is instant).
//   [tool_5 translate] buildGameflow: (events) + (news) -> (gameflow)
//   [tool_5 extract]   eventDetail:   (events) + (event_selection) -> (event_detail)
import type { GameEvent, GameMetadata, News } from './types.ts';

export interface GameflowPoint { eventId: number; elapsed: number; margin: number; scoring: boolean; type: GameEvent['type']; team: string | null }
export interface Gameflow {
  points: GameflowPoint[];
  duration: number;
  maxAbs: number;
  periodLines: number[];
  episodeBands: { episodeId: string; title: string; start: number; end: number; index: number }[];
}

export function buildGameflow(events: GameEvent[], news: News | null): Gameflow {
  const points: GameflowPoint[] = events.map((e) => ({ eventId: e.id, elapsed: e.elapsed, margin: e.scoreHome - e.scoreAway, scoring: e.points > 0, type: e.type, team: e.team }));
  const duration = Math.max(2880, ...events.map((e) => e.elapsed));
  const maxAbs = Math.max(5, ...points.map((p) => Math.abs(p.margin)));
  const periodLines: number[] = [];
  for (let t = 720; t < duration; t += t < 2880 ? 720 : 300) periodLines.push(t);
  const episodeBands = news
    ? news.order.map((id, index) => {
        const ep = news.episodes[id];
        return { episodeId: id, title: ep.title, start: ep.outline.startElapsed, end: ep.outline.endElapsed, index };
      })
    : [];
  return { points, duration, maxAbs, periodLines, episodeBands };
}

export interface EventDetail {
  event: GameEvent;
  scoreline: string;
  marginText: string;
  previous: GameEvent[];
}

export function eventDetail(events: GameEvent[], eventId: number, meta: GameMetadata): EventDetail | null {
  const i = events.findIndex((e) => e.id === eventId);
  if (i < 0) return null;
  const e = events[i];
  const m = e.scoreHome - e.scoreAway;
  return {
    event: e,
    scoreline: `${meta.away.tricode} ${e.scoreAway} – ${meta.home.tricode} ${e.scoreHome}`,
    marginText: m === 0 ? 'Tied' : `${m > 0 ? meta.home.tricode : meta.away.tricode} by ${Math.abs(m)}`,
    previous: events.slice(Math.max(0, i - 3), i).reverse(),
  };
}
