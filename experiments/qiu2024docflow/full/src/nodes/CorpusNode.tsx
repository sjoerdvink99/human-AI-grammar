// corpus_1: upload a CSV document corpus.
import type { NodeProps } from '@xyflow/react';
import { useState } from 'react';
import { loadSampleCorpus, uploadCorpus } from '../actions';
import { NodeShell } from '../components/NodeShell';
import { useStore } from '../store';
import type { PNode } from '../types';

export function CorpusNode({ id, data }: NodeProps<PNode>) {
  const corpus = useStore((s) => s.corpus);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wrap = (p: Promise<unknown>) => { setBusy(true); setErr(null); p.catch((e) => setErr(e.message)).finally(() => setBusy(false)); };
  return (
    <NodeShell id={id} type="corpus" label={data.label} run={data.run} output outputCount={corpus?.size ?? null} width={300}>
      {corpus ? (
        <div className="corpus-info">
          <div><b>{corpus.name}</b></div>
          <div className="muted">{corpus.size} documents · {corpus.columns.length} columns</div>
          <div className="chips">{corpus.columns.map((c) => <span key={c} className="chip">{c}</span>)}</div>
        </div>
      ) : (
        <div className="muted">Upload a CSV with one document per row (e.g. title, abstract, …).</div>
      )}
      <div className="row nodrag">
        <label className="btn">
          {corpus ? 'Replace CSV…' : 'Upload CSV…'}
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && wrap(uploadCorpus(e.target.files[0]))} />
        </label>
        <button className="btn secondary" disabled={busy} onClick={() => wrap(loadSampleCorpus())}>Use sample corpus</button>
      </div>
      {err && <div className="run error">⚠ {err}</div>}
    </NodeShell>
  );
}
