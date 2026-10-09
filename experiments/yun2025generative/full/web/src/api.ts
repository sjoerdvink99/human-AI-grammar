import type { Chunk, Page, Space as ServerSpace } from '../../server/types.ts';
export type * from '../../server/types.ts';

export type PublicChunk = Omit<Chunk, 'vector'> & { indexed: boolean };
export type PublicPage = Omit<Page, 'chunks'> & { chunks: PublicChunk[] };
export type PublicSpace = Omit<ServerSpace, 'pages'> & { pages: PublicPage[] };
export interface SpaceListItem { id: string; name: string; pages: number }

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

const S = (id: string) => `/api/spaces/${id}`;

export const api = {
  status: () => req<{ embeddingProvider: string }>('GET', '/api/status'),
  spaces: () => req<SpaceListItem[]>('GET', '/api/spaces'),
  createSpace: (name: string) => req<PublicSpace>('POST', '/api/spaces', { name }),
  renameSpace: (id: string, name: string) => req('PATCH', S(id), { name }),
  deleteSpace: (id: string) => req('DELETE', S(id)),
  space: (id: string) => req<PublicSpace>('GET', S(id)),
  // process 1
  addPages: (id: string, docs: { title: string; text: string }[]) => req('POST', `${S(id)}/pages`, { docs }),
  addSample: (id: string) => req('POST', `${S(id)}/sample`),
  resummarize: (id: string, pid: string) => req('POST', `${S(id)}/pages/${pid}/summarize`),
  deletePage: (id: string, pid: string) => req('DELETE', `${S(id)}/pages/${pid}`),
  // process 2
  ask: (id: string, question: string) => req('POST', `${S(id)}/chat`, { question }),
  clearChat: (id: string) => req('DELETE', `${S(id)}/chat`),
  // processes 3, 4, 5
  autoInsights: (id: string) => req('POST', `${S(id)}/insights/auto`),
  guidedInsights: (id: string, selectedPageIds: string[], focusAreas: string[]) =>
    req('POST', `${S(id)}/insights/guided`, { selectedPageIds, focusAreas }),
  followup: (id: string, wid: string, question: string) => req('POST', `${S(id)}/widgets/${wid}/followups`, { question }),
  moveNotes: (id: string, wid: string, notes: { id: string; x: number; y: number }[], groups: { theme: string; x: number; y: number }[]) =>
    req('PATCH', `${S(id)}/widgets/${wid}/notes`, { notes, groups }),
  rerun: (id: string, wid: string) => req('POST', `${S(id)}/widgets/${wid}/rerun`),
  deleteWidget: (id: string, wid: string) => req('DELETE', `${S(id)}/widgets/${wid}`),
  // processes 6, 7, 8
  importReviews: (id: string, query: string, country: string, pages: number) => req('POST', `${S(id)}/reviews`, { query, country, pages }),
  deleteReviews: (id: string, rid: string) => req('DELETE', `${S(id)}/reviews/${rid}`),
  painPoints: (id: string, reviewSetId: string, targetCategories: string[]) =>
    req('POST', `${S(id)}/painpoints`, { reviewSetId, targetCategories }),
};
