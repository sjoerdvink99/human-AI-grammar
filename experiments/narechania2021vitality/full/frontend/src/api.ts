import type { Method, Paper, Point, ScoredPaper, SimilaritySettings, WorkingAbstract } from './types'

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`
    try {
      const j = await res.json()
      msg = typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map((d: { msg: string }) => d.msg).join('; ') : JSON.stringify(j.detail)
    } catch { /* keep status text */ }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export interface CorpusResponse {
  papers: Paper[]
  projections: Record<Method, Point[]>
  facets: string[]
}

export const loadCorpus = () => call<CorpusResponse>('/api/papers')

/** tool_6 match for process 3. */
export const searchBySeeds = (seeds: number[], s: SimilaritySettings) =>
  call<{ results: ScoredPaper[] }>('/api/similar', { seeds, ...s })

/** model_1 translate + tool_6 match for process 4. */
export const searchByAbstract = (w: WorkingAbstract) =>
  call<{ results: ScoredPaper[] }>('/api/similar_abstract', w)

/** tool_7 translate: saved_papers_1 -> saved_papers_json_1. */
export async function exportSaved(ids: number[]): Promise<unknown[]> {
  return call<unknown[]>('/api/export', { ids })
}
