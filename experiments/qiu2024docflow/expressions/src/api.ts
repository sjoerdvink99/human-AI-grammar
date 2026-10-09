async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export const api = {
  embed: (texts: string[], axes: string[], batchSize: number) =>
    post<{ vectors: number[][] }>('/api/embed', { texts, axes, batchSize }),
  embedQuestion: (question: string, axes: string[]) => post<{ vector: number[] }>('/api/embed-question', { question, axes }),
  align: (texts: string[], question: string, axes: string[], batchSize: number) =>
    post<{ vectors: number[][] }>('/api/align', { texts, question, axes, batchSize }),
  answers: (question: string, texts: string[], maxWords: number) =>
    post<{ answers: string[] }>('/api/answers', { question, texts, maxWords }),
  answerEmbeddings: (question: string, answers: string[], facets: number) =>
    post<{ facets: string[]; vectors: number[][] }>('/api/answer-embeddings', { question, answers, facets }),
  savePipeline: (name: string, pipeline: unknown) => post<{ name: string }>('/api/pipelines', { name, pipeline }),
  listPipelines: async () => (await fetch('/api/pipelines')).json() as Promise<string[]>,
  loadPipeline: async (name: string) => {
    const res = await fetch(`/api/pipelines/${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error('pipeline not found');
    return res.json();
  },
};
