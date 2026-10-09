import type { DocumentRecord, Interaction, ProcessSchema, ReaderRole } from '../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export interface DocSummary {
  id: string;
  title: string;
  updatedAt: string;
  interactions: number;
  words: number;
}

export const api = {
  list: () => req<DocSummary[]>('GET', '/api/docs'),
  create: (title: string) => req<DocumentRecord>('POST', '/api/docs', { title }),
  get: (id: string) => req<DocumentRecord>('GET', `/api/docs/${id}`),
  remove: (id: string) => req('DELETE', `/api/docs/${id}`),
  save: (id: string, body: { title?: string; editorState?: unknown; plainText?: string }) =>
    req<{ version: number }>('PUT', `/api/docs/${id}`, body),
  prompt: (id: string, body: { prompt: string; draftText: string; contextText: string; anchorBefore: string }) =>
    req<Interaction>('POST', `/api/docs/${id}/interactions`, body),
  regenerate: (id: string, iid: string, draftText: string) =>
    req<Interaction>('POST', `/api/docs/${id}/interactions/${iid}/regenerate`, { draftText }),
  setOutput: (id: string, iid: string, oid: string, status: 'inserted' | 'discarded') =>
    req<Interaction>('POST', `/api/docs/${id}/interactions/${iid}/outputs/${oid}`, { status }),
  visualize: (id: string, role: ReaderRole) => req<ProcessSchema>('POST', `/api/docs/${id}/visualize`, { role }),
  rationale: (id: string, role: ReaderRole, traceId: string, text: string) =>
    req<ProcessSchema>('POST', `/api/docs/${id}/rationale`, { role, traceId, text }),
};
