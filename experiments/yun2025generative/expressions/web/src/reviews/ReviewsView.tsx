import { useCallback, useEffect, useRef, useState } from 'react';
import type { Analysis, ReviewDataset } from '../../../shared/types';
import { api, useJob } from '../api';
import { Empty, Progress } from '../components';
import AnalysisView from './AnalysisView';

type DatasetInfo = Omit<ReviewDataset, 'reviews'> & { count: number };

export default function ReviewsView() {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dataset, setDataset] = useState<ReviewDataset | null>(null);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  /** app_target */
  const [target, setTarget] = useState({ query: '', country: 'us', pages: 5 });
  const [k, setK] = useState(8);
  /** target_categories (process 8) */
  const [categories, setCategories] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const fetchJob = useJob<ReviewDataset>();
  const discover = useJob<Analysis>();
  const focused = useJob<Analysis>();
  const [err, setErr] = useState<string | null>(null);

  const loadDatasets = useCallback(async () => {
    const d = await api<DatasetInfo[]>('/api/reviews/datasets');
    setDatasets(d);
    setActiveId((a) => a ?? d[0]?.id ?? null);
  }, []);
  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);
  useEffect(() => {
    if (!activeId) return setDataset(null);
    api<ReviewDataset>(`/api/reviews/datasets/${activeId}`).then(setDataset).catch(() => setDataset(null));
    api<Analysis[]>(`/api/reviews/analyses?datasetId=${activeId}`).then((a) => {
      setAnalyses(a);
      setAnalysisId(a[0]?.id ?? null);
    });
  }, [activeId]);

  const added = (id?: string) => {
    if (!id) return;
    loadDatasets();
    setActiveId(id);
  };
  const addAnalysis = (a?: Analysis) => {
    if (!a) return;
    setAnalyses((x) => [a, ...x]);
    setAnalysisId(a.id);
  };
  const analysis = analyses.find((a) => a.id === analysisId) ?? null;
  const catList = categories.split(/\n|,/).map((c) => c.trim()).filter(Boolean);

  return (
    <div className="space">
      <aside className="sidebar">
        <h2>Get reviews</h2>
        <form
          className="card"
          onSubmit={async (e) => {
            e.preventDefault();
            added((await fetchJob.run('/api/reviews/fetch', target))?.id);
          }}
        >
          <label className="field">
            App Store app (name, id, or URL)
            <input value={target.query} placeholder="e.g. 284882215 or an app name" onChange={(e) => setTarget({ ...target, query: e.target.value })} />
          </label>
          <div className="row">
            <label className="field">
              Store
              <input value={target.country} maxLength={2} style={{ width: 50 }} onChange={(e) => setTarget({ ...target, country: e.target.value })} />
            </label>
            <label className="field">
              Pages (50 each)
              <input type="number" min={1} max={10} value={target.pages} style={{ width: 60 }} onChange={(e) => setTarget({ ...target, pages: Number(e.target.value) })} />
            </label>
          </div>
          <button className="primary" disabled={fetchJob.running || !target.query.trim()}>Fetch reviews</button>
          <Progress {...fetchJob} />
        </form>
        <div className="row wrap">
          <button onClick={() => fileRef.current?.click()}>Upload CSV/JSON</button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const form = new FormData();
              form.append('file', f);
              try {
                added((await api<DatasetInfo>('/api/reviews/upload', { form })).id);
                setErr(null);
              } catch (x) {
                setErr((x as Error).message);
              }
              e.target.value = '';
            }}
          />
          <button onClick={async () => added((await api<DatasetInfo>('/api/reviews/sample', { body: {} })).id)}>Load sample reviews</button>
        </div>
        {err && <div className="error small">{err}</div>}
        <h2>Datasets</h2>
        <ul className="page-list">
          {datasets.map((d) => (
            <li key={d.id} className={d.id === activeId ? 'active' : ''}>
              <button className="page-link" onClick={() => setActiveId(d.id)}>
                <span className="page-title">{d.name}</span>
                <span className="page-summary">{d.count} reviews · {d.source}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <section className="content">
        {!dataset ? (
          <Empty>Fetch, upload, or load sample reviews to begin.</Empty>
        ) : (
          <div className="panel">
            <div className="row between">
              <h1>{dataset.name}</h1>
              <button
                className="danger small"
                onClick={async () => {
                  if (!confirm('Delete this dataset?')) return;
                  await api(`/api/reviews/datasets/${dataset.id}`, { method: 'DELETE' });
                  setActiveId(null);
                  loadDatasets();
                }}
              >
                Delete dataset
              </button>
            </div>
            <ReviewsTable dataset={dataset} />
            <div className="two-col">
              <section className="card">
                <h3>Discover pain points</h3>
                <p className="muted small">Clusters review sentences and names each cluster.</p>
                <label className="field">
                  Number of clusters
                  <input type="number" min={2} max={20} value={k} onChange={(e) => setK(Number(e.target.value))} style={{ width: 70 }} />
                </label>
                <button className="primary" disabled={discover.running} onClick={async () => addAnalysis(await discover.run('/api/reviews/discover', { datasetId: dataset.id, k }))}>
                  Discover pain points
                </button>
                <Progress {...discover} />
              </section>
              <section className="card">
                <h3>Focused analysis</h3>
                <p className="muted small">Name the categories you care about (one per line or comma-separated).</p>
                <textarea rows={4} placeholder={'login problems\nsync\npricing'} value={categories} onChange={(e) => setCategories(e.target.value)} />
                <button
                  className="primary"
                  disabled={focused.running || !catList.length}
                  onClick={async () => addAnalysis(await focused.run('/api/reviews/focused', { datasetId: dataset.id, targetCategories: catList }))}
                >
                  Analyse {catList.length || ''} categor{catList.length === 1 ? 'y' : 'ies'}
                </button>
                <Progress {...focused} />
              </section>
            </div>
            {!!analyses.length && (
              <div className="row wrap analysis-tabs">
                {analyses.map((a) => (
                  <button key={a.id} className={a.id === analysisId ? 'active' : ''} onClick={() => setAnalysisId(a.id)}>
                    <span className={`badge ${a.kind}`}>{a.kind}</span> {new Date(a.createdAt).toLocaleString()}
                  </button>
                ))}
              </div>
            )}
            {analysis && <AnalysisView analysis={analysis} />}
          </div>
        )}
      </section>
    </div>
  );
}

function ReviewsTable({ dataset }: { dataset: ReviewDataset }) {
  const [n, setN] = useState(8);
  const dates = dataset.reviews.map((r) => r.date).sort();
  return (
    <details className="card">
      <summary>
        {dataset.reviews.length} reviews · {dates[0]?.slice(0, 10)} – {dates[dates.length - 1]?.slice(0, 10)}
      </summary>
      <table className="sheet">
        <thead>
          <tr><th>Date</th><th>Rating</th><th>Review</th></tr>
        </thead>
        <tbody>
          {dataset.reviews.slice(0, n).map((r) => (
            <tr key={r.id}>
              <td className="nowrap">{r.date.slice(0, 10)}</td>
              <td>{r.rating ?? '–'}</td>
              <td>{r.title && <strong>{r.title} </strong>}{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {n < dataset.reviews.length && <button className="small" onClick={() => setN(n + 25)}>Show more</button>}
    </details>
  );
}
