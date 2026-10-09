import type { ChartContext, DataSummary, Row, VLSpec, WidgetRaw } from './types'

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(await errorText(res))
  return res.json()
}

async function errorText(res: Response) {
  try {
    const j = await res.json()
    return typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)
  } catch {
    return `${res.status} ${res.statusText}`
  }
}

export interface SpecReply { spec_text: string; session_id: string | null }

export const api = {
  async parseFile(file: File): Promise<{ name: string; rows: Row[] }> {
    const fd = new FormData()
    fd.append('file', file)
    const res = await fetch('/api/dataset/parse', { method: 'POST', body: fd })
    if (!res.ok) throw new Error(await errorText(res))
    return res.json()
  },
  async sample(name: string): Promise<{ name: string; rows: Row[] }> {
    const res = await fetch(`/api/samples/${name}`)
    if (!res.ok) throw new Error(await errorText(res))
    return res.json()
  },
  extractSummary: (rows: Row[], name: string) => post<DataSummary>('/api/summary/extract', { rows, name }),
  expandSummary: (summary: DataSummary) => post<DataSummary>('/api/summary/expand', { summary }),
  generateChart: (summary: DataSummary, chart_prompt: string) => post<SpecReply>('/api/chart/generate', { summary, chart_prompt }),
  modifyChart: (summary: DataSummary, spec: VLSpec, context: ChartContext, edit_prompt: string) =>
    post<SpecReply>('/api/chart/modify', { summary, spec, context, edit_prompt }),
  repairChart: (session_id: string, error: string) => post<SpecReply>('/api/chart/repair', { session_id, error }),
  generateWidget: (mode: 'edit' | 'request', summary: DataSummary, spec: VLSpec, context: ChartContext, prompt: string) =>
    post<WidgetRaw>('/api/widget/generate', { mode, summary, spec, context, prompt }),
}
