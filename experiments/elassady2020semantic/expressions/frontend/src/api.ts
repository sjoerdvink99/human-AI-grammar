import type {
  AcceptedAction, ConceptVector, CorpusKeyword, DocumentDetail, EditAction, ProjectionUpdate,
  RecommendResult, SeedConcept, TopicDocument, TopicUpdate, Workspace,
} from "./types";

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch { /* keep status text */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // process 1
  load: (source: "20news" | "upload", texts?: string[], max_docs = 2000) =>
    call<{ n_documents: number; vocab_size: number; embedding_source: string; labels: string[] }>(
      "POST", "/api/p1/load", { source, texts, max_docs }),
  keywords: () => call<{ corpus_keywords: CorpusKeyword[] }>("POST", "/api/p1/keywords"),
  seedConcepts: (n_concepts: number) => call<{ seed_concepts: SeedConcept[] }>("POST", "/api/p1/seed-concepts", { n_concepts }),
  expand: (per_concept: number) => call<{ concept_vectors: ConceptVector[] }>("POST", "/api/p1/expand", { per_concept }),
  revector: (concepts: ConceptVector[]) => call<{ concept_vectors: ConceptVector[] }>("POST", "/api/p1/revector", { concepts }),
  vocab: (q: string) => call<{ words: string[] }>("GET", `/api/p1/vocab?q=${encodeURIComponent(q)}`),
  build: (concepts: ConceptVector[]) => call<Workspace>("POST", "/api/p1/build", { concepts }),
  workspace: () => call<Workspace>("GET", "/api/workspace"),
  // process 2
  topicDocuments: (topicId: string) =>
    call<{ topic_id: string; total: number; topic_documents: TopicDocument[] }>("GET", `/api/p2/topics/${encodeURIComponent(topicId)}/documents`),
  document: (docId: number, topicId: string | null) =>
    call<DocumentDetail>("GET", `/api/p2/documents/${docId}${topicId ? `?topic_id=${encodeURIComponent(topicId)}` : ""}`),
  // process 3
  edit: (words: string[], action: EditAction, target?: string | null, name?: string | null) =>
    call<Workspace>("POST", "/api/p3/edit", { words, action, target, name }),
  undo: () => call<Workspace>("POST", "/api/concepts/undo"),
  // process 4
  recommend: () => call<RecommendResult>("POST", "/api/p4/recommend"),
  decide: (recommendation_id: string, action: AcceptedAction) =>
    call<RecommendResult & { workspace: Workspace }>("POST", "/api/p4/decide", { recommendation_id, action }),
  // process 5
  project: (method: ProjectionUpdate) => call<Workspace>("POST", "/api/p5/project", { method }),
  // process 6
  retrain: (update: TopicUpdate) => call<Workspace>("POST", "/api/p6/retrain", { update }),
};
