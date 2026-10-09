// Typed client for the backend. Types are named after the design's representations.

export type Column = {
  name: string
  dtype: 'numeric' | 'text'
  n_unique: number
  suggested_nominal: boolean
  values?: string[]
  min?: number
  max?: number
}

/** dataset_1 (summary; the table itself lives on the server) */
export type Dataset = {
  session_id: string
  name: string
  n_rows: number
  columns: Column[]
  preview: Record<string, string>[]
}

/** causal_settings_1 */
export type CausalSettings = { label: string; nominal: string[]; p_value: number }

export type GraphEdge = { source: string; target: string; directed: boolean; weight: number | null }
/** causal_graph / causal_model / refined_causal_model / debiased_causal_model */
export type CausalModel = { nodes: string[]; edges: GraphEdge[] }

export type ModelPayload = {
  model: CausalModel
  version: number
  bic: number
  history: { version: number; bic: number }[]
  undirected: number
  bic_change?: number // bic_change_1
  edit?: EdgeEdit
}

export type EdgeEdit = {
  op: 'add' | 'delete' | 'reverse' | 'orient' | 'set_weight'
  source: string
  target: string
  weight?: number | null
}

/** focus_1 */
export type Focus = { kind: 'node'; id: string } | { kind: 'edge'; source: string; target: string }

/** distribution_view_1 (data behind the chart) */
export type DistributionView = {
  kind: 'node' | 'edge'
  type: 'categorical' | 'numeric' | 'relationship'
  attribute?: string
  source?: string
  target?: string
  measure?: string
  bins: string[]
  counts?: number[]
  original: (number | null)[]
  debiased?: (number | null)[]
}

/** endpoints_1 */
export type Endpoints = { source: string; outcome: string }
/** causal_paths_1* */
export type CausalPath = { nodes: string[]; effect: number }

export type Condition = { attr: string; op: '==' | '!=' | '>=' | '<' | '>' | '<='; value: string | number }
/** evaluation_settings_1 */
export type EvaluationSettings = {
  mode: 'attribute' | 'subgroups'
  sensitive?: string
  privileged?: string[] | { op: string; value: number }
  group_a: Condition[]
  group_b: Condition[]
  classifier: 'logistic_regression' | 'random_forest' | 'decision_tree' | 'naive_bayes'
  favorable: string
}

/** original_metrics_1 / debiased_metrics_1 */
export type Metrics = {
  groups: { a: string; b: string; size_a: number; size_b: number }
  classifier: string
  favorable: string
  dataset: Record<string, number | null>
  model: Record<string, number | null>
  distortion?: { mean: number; rows_changed: number; rows_total: number; per_attribute: Record<string, number> }
}

export type Round = { round: number; edits: string[]; metrics: Metrics }

export type DebiasResult = {
  debiased_causal_model: CausalModel
  version: number
  affected: string[]
  rows_changed: number
  edit: EdgeEdit | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init)
  if (!r.ok) {
    let msg = r.statusText
    try {
      const body = await r.json()
      msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* keep statusText */
    }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}

const post = <T,>(path: string, body?: unknown) =>
  call<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const api = {
  datasets: () => call<{ name: string; description: string }[]>('/api/datasets'),
  loadSample: (name: string) => post<Dataset>('/api/dataset/sample', { name }),
  upload: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return call<Dataset>('/api/dataset/upload', { method: 'POST', body: fd })
  },
  generate: (sid: string, s: CausalSettings) =>
    post<ModelPayload & { causal_graph: CausalModel }>(`/api/${sid}/causal/generate`, s),
  refineEdit: (sid: string, e: EdgeEdit) => post<ModelPayload>(`/api/${sid}/causal/edit`, e),
  refineUndo: (sid: string) => post<ModelPayload>(`/api/${sid}/causal/undo`),
  accept: (sid: string) => post<{ refined_causal_model: CausalModel }>(`/api/${sid}/causal/accept`),
  reopen: (sid: string) => post<ModelPayload>(`/api/${sid}/causal/reopen`),
  distribution: (sid: string, f: Focus) => {
    const q = f.kind === 'node' ? `node=${encodeURIComponent(f.id)}` : `source=${encodeURIComponent(f.source)}&target=${encodeURIComponent(f.target)}`
    return call<DistributionView>(`/api/${sid}/distribution?${q}`)
  },
  paths: (sid: string, ep: Endpoints) => post<{ paths: CausalPath[] }>(`/api/${sid}/paths`, ep),
  evaluate: (sid: string, es: EvaluationSettings) =>
    post<{ original_metrics: Metrics; evaluation_settings: EvaluationSettings }>(`/api/${sid}/evaluate`, es),
  debiasEdit: (sid: string, e: EdgeEdit) => post<DebiasResult>(`/api/${sid}/debias/edit`, e),
  debiasUndo: (sid: string) => post<DebiasResult>(`/api/${sid}/debias/undo`),
  debiasEvaluate: (sid: string) =>
    post<{ debiased_metrics: Metrics; original_metrics: Metrics; rounds: Round[] }>(`/api/${sid}/debias/evaluate`),
  exportUrl: (sid: string) => `/api/${sid}/export`,
}
