import type {
  Bootstrap, InterpretivePath, MetapathStat, MetapathStrategy, MetapathSummary, PipelineStep, VersionData,
} from '../../shared/types.ts';

async function req<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export interface JobStatus {
  kind?: 'prepare' | 'retrain';
  running: boolean;
  steps: PipelineStep[];
  log: string[];
  error?: string;
  resultVersion?: number;
}

export interface GeneInfo {
  id: string;
  description: string;
  sequence: string;
  diseases: string[];
  knownPartners: string[];
  descriptionFeatures: number[] | null;
}

export const api = {
  bootstrap: () => req<Bootstrap>('/api/bootstrap'),
  prepare: (force: boolean) => req<{ started: boolean }>('/api/prepare', { force }),
  status: () => req<JobStatus>('/api/status'),
  version: (id: number) => req<VersionData>(`/api/versions/${id}`),
  setActive: (id: number) => req<{ activeVersion: number }>('/api/versions/active', { id }),
  paths: (v: number, a: string, b: string) => req<InterpretivePath[]>(`/api/paths?v=${v}&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  metapaths: (v: number) => req<MetapathStat[]>(`/api/metapaths?v=${v}`),
  metapathExamples: (v: number, metapath: string) => req<InterpretivePath[]>(`/api/metapath-examples?v=${v}&metapath=${encodeURIComponent(metapath)}`),
  metapathSummary: (v: number, path: InterpretivePath) => req<MetapathSummary>('/api/metapath-summary', { v, path }),
  preview: (v: number, strategy: MetapathStrategy) => req<{ count: number; sample: string[]; affectedPairs: number }>('/api/strategy/preview', { v, strategy }),
  retrain: (v: number, strategy: MetapathStrategy, note: string) => req<{ started: boolean }>('/api/retrain', { v, strategy, note }),
  groupPaths: (v: number, primary: string, genes: string[]) => req<Record<string, InterpretivePath[]>>('/api/group-paths', { v, primary, genes }),
  gene: (id: string) => req<GeneInfo>(`/api/gene/${encodeURIComponent(id)}`),
};

export const DESCRIPTION_AXES = [
  'DSB repair', 'BER/SSB repair', 'Mismatch repair', 'DNA damage checkpoint', 'Cell cycle', 'RAS signalling',
  'PI3K-AKT-mTOR', 'Chromatin remodelling', 'Transcription', 'Apoptosis', 'Metabolism', 'Oxidative stress/hypoxia',
  'Kinase activity', 'Nuclear', 'Membrane/cytoplasm', 'Druggable',
];
