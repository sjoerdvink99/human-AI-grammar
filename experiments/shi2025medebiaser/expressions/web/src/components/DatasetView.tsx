// Process 1, first half: images_1 + labels_1 → [tool extract] label_statistics_1 → [tool translate] cooccurrence_view_1
import { useEffect, useRef, useState } from 'react';
import type { CooccurrenceView, LabelStatistics } from '../../../shared/types.ts';
import { api } from '../api.ts';
import type { Ctx } from '../App.tsx';
import { CooccurrenceMatrix, LabelBars } from './Charts.tsx';
import { clearImageCache, HeatImage } from './HeatImage.tsx';

export function DatasetView({ ctx, onNext }: { ctx: Ctx; onNext: () => void }) {
  const { state } = ctx;
  const [stats, setStats] = useState<{ statistics: LabelStatistics; view: CooccurrenceView } | null>(null);
  const [count, setCount] = useState(400);
  const [seed, setSeed] = useState(1);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const imgInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!state.labels) return setStats(null);
    api<{ statistics: LabelStatistics; view: CooccurrenceView }>('/label-statistics').then(setStats).catch((e) => ctx.setError(String(e)));
  }, [state.datasetName, state.labels]);

  async function replaceDataset(fn: () => Promise<unknown>) {
    if (state.classifiers.length && !confirm('Loading a new dataset discards the trained classifiers and all rounds. Continue?')) return;
    setLoading(true);
    try {
      await fn();
      clearImageCache();
      setPage(0);
      await ctx.refresh();
    } catch (e) {
      ctx.setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const loadSynthetic = () => replaceDataset(() => api('/dataset/synthetic', { method: 'POST', json: { count, seed } }));
  const upload = () =>
    replaceDataset(async () => {
      const fd = new FormData();
      for (const f of imgInput.current?.files ?? []) fd.append('images', f);
      const csv = csvInput.current?.files?.[0];
      if (csv) fd.append('labels', csv);
      await api('/dataset/upload', { method: 'POST', body: fd });
    });

  const labels = state.labels;
  const li = filter && labels ? labels.labelNames.indexOf(filter) : -1;
  const images = state.images.filter((im) => li < 0 || labels!.rows[im.id][li]);
  const perPage = 48;
  const pageImages = images.slice(page * perPage, (page + 1) * perPage);

  return (
    <div className="view">
      <section className="panel">
        <h2>Dataset <span className="muted">images + labels</span></h2>
        <div className="row wrap">
          <div className="card">
            <h3>Built-in demo: synthetic shapes</h3>
            <p className="muted">Multi-label images of circles, squares, triangles and crosses. It has a planted shortcut (a yellow corner tag that mostly appears with circles) and correlated labels (square & triangle).</p>
            <div className="row">
              <label>Images <input type="number" min={40} max={1000} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
              <label>Seed <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} /></label>
              <button className="primary" onClick={loadSynthetic} disabled={loading || ctx.busy}>Generate</button>
            </div>
          </div>
          <div className="card">
            <h3>Upload your own</h3>
            <p className="muted">PNG/JPEG images (center-cropped and resized to 64×64), plus a CSV with either <code>filename,labels</code> (labels separated by <code>;</code>) or <code>filename,label_a,label_b,…</code> with 0/1 values.</p>
            <div className="row wrap">
              <label>Images <input ref={imgInput} type="file" multiple accept="image/png,image/jpeg" /></label>
              <label>Labels CSV <input ref={csvInput} type="file" accept=".csv,text/csv" /></label>
              <button onClick={upload} disabled={loading || ctx.busy}>Upload</button>
            </div>
          </div>
        </div>
        {state.datasetName && <p>Current dataset: <strong>{state.datasetName}</strong></p>}
      </section>

      {stats && (
        <section className="panel">
          <h2>Label statistics <span className="muted">tool extract → tool translate</span></h2>
          <div className="row wrap top">
            <div>
              <h3>Images per label</h3>
              <LabelBars view={stats.view} />
              <h3>Labels per image</h3>
              <table className="table compact">
                <thead><tr><th>labels</th><th>images</th></tr></thead>
                <tbody>{stats.statistics.labelsPerImage.map((r) => <tr key={r.k}><td>{r.k}</td><td>{r.images}</td></tr>)}</tbody>
              </table>
              <table className="table compact">
                <thead><tr><th>label</th><th>count</th><th>frequency</th></tr></thead>
                <tbody>
                  {stats.statistics.perLabel.map((p) => (
                    <tr key={p.label}><td>{p.label}</td><td>{p.count}</td><td>{(p.frequency * 100).toFixed(1)}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3>Co-occurrence <span className="muted">(hover for conditional frequency)</span></h3>
              <CooccurrenceMatrix view={stats.view} />
            </div>
          </div>
          <button className="primary" onClick={onNext}>Continue to model & training →</button>
        </section>
      )}

      {labels && (
        <section className="panel">
          <h2>Images & labels <span className="muted">{images.length} images</span></h2>
          <div className="row wrap">
            <button className={!filter ? 'on small' : 'small'} onClick={() => { setFilter(null); setPage(0); }}>all</button>
            {labels.labelNames.map((l) => (
              <button key={l} className={filter === l ? 'on small' : 'small'} onClick={() => { setFilter(l); setPage(0); }}>{l}</button>
            ))}
            <span className="spacer" />
            <button className="small" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
            <span className="muted">page {page + 1} / {Math.max(1, Math.ceil(images.length / perPage))}</span>
            <button className="small" disabled={(page + 1) * perPage >= images.length} onClick={() => setPage(page + 1)}>›</button>
          </div>
          <div className="gallery">
            {pageImages.map((im) => (
              <div key={im.id} className="thumb">
                <HeatImage imageId={im.id} size={96} title={im.name} />
                <div className="chips">
                  {labels.labelNames.filter((_, i) => labels.rows[im.id][i]).map((l) => <span key={l} className="chip">{l}</span>)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
