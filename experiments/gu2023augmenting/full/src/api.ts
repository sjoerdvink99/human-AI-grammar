import type { Analysis, EvidenceCard, MitosisJudgment, PipelineStatus, Recommendations, Scan } from '../shared/types';

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json();
}

export type StoredAnalysis = Analysis & { recommendations: Recommendations };

export const api = {
  listScans: () => fetch('/api/scans').then((r) => j<Scan[]>(r)),
  synthetic: (seed?: number) =>
    fetch('/api/scans/synthetic', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seed }) }).then((r) => j<Scan>(r)),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch('/api/scans/upload', { method: 'POST', body: fd }).then((r) => j<Scan>(r));
  },
  getScan: (id: string) => fetch(`/api/scans/${id}`).then((r) => j<{ scan: Scan; analysis: StoredAnalysis | null; status: PipelineStatus }>(r)),
  analyze: (id: string) => fetch(`/api/scans/${id}/analyze`, { method: 'POST' }).then((r) => j<PipelineStatus>(r)),
  status: (id: string) => fetch(`/api/scans/${id}/status`).then((r) => j<PipelineStatus>(r)),
  evidence: (id: string, cellId: string) => fetch(`/api/scans/${id}/evidence/${cellId}`).then((r) => j<EvidenceCard>(r)),
  judgments: (id: string) => fetch(`/api/scans/${id}/judgments`).then((r) => j<Record<string, MitosisJudgment>>(r)),
  judge: (id: string, cellId: string, judgment: MitosisJudgment | null) =>
    fetch(`/api/scans/${id}/judgments/${cellId}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ judgment }) }).then((r) =>
      j<Record<string, MitosisJudgment>>(r),
    ),
};
