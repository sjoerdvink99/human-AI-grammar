import { useMemo, useRef, useState } from 'react';
import { inBatches, postJSON } from '../api';
import { pca2 } from '../core/tools';
import type { Embedding, EmbeddingAspect, Prediction, Row, RowTag } from '../core/types';
import { AXES, BATCH } from '../shared/llm';
import { PALETTE } from '../state';

/** Process 8: human specify r22 → model_2 translate r23 → tool_3 assign r24. */
export function ExplorePanel(p: {
  rows: Row[];
  aspect: EmbeddingAspect;
  embeddings: Partial<Record<EmbeddingAspect, Embedding[]>>;
  clusters: RowTag[];
  k: number;
  predictions: Prediction[];
  labels: string[];
  onAspect: (a: EmbeddingAspect) => void;
  onEmbeddings: (a: EmbeddingAspect, e: Embedding[]) => void;
  onK: (k: number) => void;
}) {
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState('');
  const [colorBy, setColorBy] = useState<'cluster' | 'prediction'>('cluster');
  const [hover, setHover] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const embs = p.embeddings[p.aspect];

  const run = async () => {
    setErr('');
    abort.current = new AbortController();
    setBusy({ done: 0, total: p.rows.length });
    const { results, errors } = await inBatches(
      p.rows.map((r) => ({ id: r.id, text: r.text })),
      BATCH.translate,
      3,
      async (batch) => (await postJSON<{ embeddings: Embedding[] }>('/api/translate', { rows: batch, aspect: p.aspect }, abort.current!.signal)).embeddings,
      (done, total) => setBusy({ done, total }),
      abort.current.signal,
    );
    setBusy(null);
    if (errors.length) setErr(`${errors.length} batch(es) failed: ${errors[0]}`);
    const missing = p.rows.length - results.length;
    if (missing > 0 && !errors.length) setErr(`${missing} rows were not returned by the model; they are left out of the map.`);
    if (results.length) p.onEmbeddings(p.aspect, results);
  };

  const pts = useMemo(() => {
    if (!embs?.length) return [];
    const xy = pca2(embs.map((e) => e.vector));
    const xs = xy.map((q) => q[0]), ys = xy.map((q) => q[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return embs.map((e, i) => ({ rowId: e.rowId, x: 10 + ((xy[i][0] - x0) / (x1 - x0 || 1)) * 280, y: 10 + ((xy[i][1] - y0) / (y1 - y0 || 1)) * 220 }));
  }, [embs]);
  const clusterOf = new Map(p.clusters.map((c) => [c.rowId, c.label]));
  const predOf = new Map(p.predictions.filter((x) => !x.abstain).map((x) => [x.rowId, x.label]));
  const textOf = new Map(p.rows.map((r) => [r.id, r.text]));
  const colour = (rowId: string) => {
    if (colorBy === 'cluster') { const c = clusterOf.get(rowId); return c ? PALETTE[(Number(c.split(' ')[1]) - 1) % PALETTE.length] : '#bbb'; }
    const l = predOf.get(rowId); return l ? PALETTE[p.labels.indexOf(l) % PALETTE.length] : '#ccc';
  };
  const clusterSizes = [...new Set(p.clusters.map((c) => c.label))].sort().map((c) => [c, p.clusters.filter((x) => x.label === c).length] as const);

  return (
    <div className="panel">
      <h3>Embedding map</h3>
      <p className="small muted">Claude scores every row on eight axes of the chosen aspect; rows are then clustered with k-means and projected to 2-D.</p>
      <div className="seg">
        {(Object.keys(AXES) as EmbeddingAspect[]).map((a) => (
          <button key={a} className={p.aspect === a ? 'on' : ''} onClick={() => p.onAspect(a)} disabled={!!busy}>{a}</button>
        ))}
      </div>
      <p className="small muted">Axes: {AXES[p.aspect].join(' · ')}</p>
      <div className="row gap">
        {!busy && <button className="primary" onClick={run}>{embs ? 'Re-embed' : 'Embed rows'} with Claude</button>}
        {busy && (
          <>
            <span className="spinner" /> <span className="small">{busy.done}/{busy.total} rows</span>
            <button className="ghost small" onClick={() => { abort.current?.abort(); setBusy(null); }}>Cancel</button>
          </>
        )}
        <label className="small">k = <input type="number" min={2} max={12} value={p.k} onChange={(e) => p.onK(Math.max(2, Math.min(12, Number(e.target.value) || 2)))} style={{ width: 48 }} /></label>
      </div>
      {err && <p className="error small">{err}</p>}
      {pts.length > 0 && (
        <>
          <div className="row gap small">
            colour by
            <div className="seg">
              <button className={colorBy === 'cluster' ? 'on' : ''} onClick={() => setColorBy('cluster')}>cluster</button>
              <button className={colorBy === 'prediction' ? 'on' : ''} onClick={() => setColorBy('prediction')}>model label</button>
            </div>
          </div>
          <svg viewBox="0 0 300 240" className="scatter">
            {pts.map((q) => (
              <circle
                key={q.rowId}
                cx={q.x}
                cy={q.y}
                r={hover === q.rowId ? 6 : 4}
                fill={colour(q.rowId)}
                stroke="#fff"
                strokeWidth={1}
                onMouseEnter={() => setHover(q.rowId)}
                onMouseLeave={() => setHover(null)}
                onClick={() => document.getElementById(`row-${q.rowId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              />
            ))}
          </svg>
          <div className="hoverbox small">{hover ? <><b>{clusterOf.get(hover)}</b> · {textOf.get(hover)}</> : 'Hover a point to read the row; click to scroll to it.'}</div>
          <div className="small">{clusterSizes.map(([c, n]) => <span key={c} className="tag" style={{ borderColor: PALETTE[(Number(c.split(' ')[1]) - 1) % PALETTE.length] }}>{c}: {n}</span>)}</div>
        </>
      )}
    </div>
  );
}
