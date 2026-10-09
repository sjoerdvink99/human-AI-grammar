import type { ChartSettings, DataFact, EventDetail, GameData, GameFlowPoint, GameSummary, News, PipelineMessage } from '../shared/types.ts';

async function json<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

async function streamNDJSON(url: string, body: unknown, onMessage: (m: PipelineMessage) => void): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.body) throw new Error('No response body');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onMessage(JSON.parse(line));
    }
  }
}

export const api = {
  games: () => json<GameSummary[]>('/api/games'),
  game: (id: string) => json<GameData>(`/api/games/${id}`), // process 1: tool_1 execute
  story: (gameId: string, insight: string, on: (m: PipelineMessage) => void) => streamNDJSON('/api/story', { gameId, insight }, on), // process 2
  gameflow: (gameId: string) => json<GameFlowPoint[]>('/api/gameflow', { gameId }), // process 3
  eventDetail: (gameId: string, eventId: number, news: News | null) => json<EventDetail>('/api/event-detail', { gameId, eventId, news }),
  reorder: (news: News, order: string[]) => json<News>('/api/reorder', { news, order }), // process 4
  revise: (news: News, edits: Record<string, string>, on: (m: PipelineMessage) => void) => streamNDJSON('/api/revise', { news, edits }, on), // process 5
  customize: (news: News, edits: { episodeId: string; fact: DataFact; settings: ChartSettings }[]) => json<News>('/api/customize', { news, edits }), // process 6
};
