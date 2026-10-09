import type {
  ConceptVector,
  DocumentDetail,
  EditRequest,
  GuideStep,
  TopicDocument,
  WorkspaceView,
} from '../../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export interface Progress {
  busy: boolean;
  stage: string;
  error: string | null;
}

export type CorpusInput = 'sample' | { name: string; docs: { title?: string; text: string }[] };

export const api = {
  progress: () => req<Progress>('GET', '/api/progress'),
  workspace: () => req<WorkspaceView | null>('GET', '/api/workspace'),
  vocabulary: () => req<string[]>('GET', '/api/vocabulary'),
  extract: (corpus: CorpusInput, k: number) =>
    req<{ conceptVectors: ConceptVector[]; vocabulary: string[]; embeddingSource: string }>('POST', '/api/init/extract', { corpus, k }),
  build: (concepts: ConceptVector[]) => req<WorkspaceView>('POST', '/api/init/build', { concepts }),
  topicDocuments: (id: string) => req<TopicDocument[]>('GET', `/api/topics/${encodeURIComponent(id)}/documents`),
  document: (id: string) => req<DocumentDetail>('GET', `/api/documents/${encodeURIComponent(id)}`),
  edit: (e: EditRequest) => req<WorkspaceView>('POST', '/api/concepts/edit', e),
  guideStart: () => req<GuideStep>('POST', '/api/guide/start'),
  guideNext: () => req<GuideStep>('POST', '/api/guide/next'),
  guideRespond: (id: string, decision: 'accept' | 'skip') =>
    req<{ view: WorkspaceView; next: GuideStep }>('POST', '/api/guide/respond', { id, decision }),
  updateProjection: () => req<WorkspaceView>('POST', '/api/projection/update'),
  updateTopics: () => req<WorkspaceView>('POST', '/api/topics/update'),
};
