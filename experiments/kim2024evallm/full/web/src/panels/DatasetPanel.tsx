import { useMemo, useState } from 'react';
import { useApp } from '../App';
import { api } from '../api';
import { FileButton, Spinner } from '../components/common';

/** Processes 2 (manual sampling), 3 (embedding + clustering status) and 4 (diverse sampling). */
export function DatasetPanel() {
  const { ws, editable, update, refresh, setError, flush } = useApp();
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { dataset } = ws;
  const sampled = new Set(editable.sampledInputIds);

  const clusterOf = useMemo(() => new Map(dataset.inputs.map((x, i) => [x.id, dataset.clusters[i]])), [dataset]);
  const visible = dataset.inputs.filter((x) => !query || x.text.toLowerCase().includes(query.toLowerCase()));
  const shown = showAll || query ? visible : visible.slice(0, 50);

  const toggle = (id: string) =>
    update({ sampledInputIds: sampled.has(id) ? editable.sampledInputIds.filter((x) => x !== id) : [...editable.sampledInputIds, id] });

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="row-between">
        <h3>Inputs</h3>
        <span className="small muted">
          {sampled.size} sampled / {dataset.inputs.length}
        </span>
      </div>
      <div className="row wrap">
        <FileButton
          label="Upload dataset"
          accept=".txt,.csv,.json,.jsonl"
          onFile={(f) =>
            act(async () => {
              await flush();
              await api.uploadDataset(f.name, await f.text());
              update({ sampledInputIds: [] });
              await refresh();
            })
          }
        />
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            act(async () => {
              await flush();
              await api.loadExampleDataset();
              const next = await api.workspace();
              update({ sampledInputIds: [], ...(editable.task ? {} : { task: next.task }) });
              await refresh();
            })
          }
        >
          Load example
        </button>
      </div>
      <p className="small muted">.txt (one input per line), .csv (column “input” or first column), .json/.jsonl (strings or objects with “input”).</p>

      {dataset.status === 'embedding' && (
        <p className="small">
          <Spinner /> Embedding inputs and clustering for diverse sampling…
        </p>
      )}
      {dataset.status === 'error' && <p className="err small">Clustering failed: {dataset.error}</p>}
      {dataset.status === 'ready' && (
        <>
          <p className="small muted">
            {new Set(dataset.clusters).size} clusters · {dataset.embeddingMethod}
          </p>
          <div className="row">
            <button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const { sampledInputIds } = await api.sampleDiverse(count);
                  update({ sampledInputIds });
                })
              }
            >
              Sample diverse
            </button>
            <input type="number" min={1} max={dataset.inputs.length} value={count} onChange={(e) => setCount(Number(e.target.value))} className="num" />
            <span className="small muted">inputs</span>
            {sampled.size > 0 && (
              <button className="ghost small" onClick={() => update({ sampledInputIds: [] })}>
                Clear
              </button>
            )}
          </div>
        </>
      )}

      {dataset.inputs.length > 0 && (
        <>
          <input className="search" placeholder="Search inputs…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="input-list">
            {shown.map((x) => (
              <li key={x.id} className={sampled.has(x.id) ? 'checked' : ''} onClick={() => toggle(x.id)}>
                <input type="checkbox" readOnly checked={sampled.has(x.id)} />
                <span className="input-text">{x.text}</span>
                {clusterOf.get(x.id) !== undefined && <span className="cluster-tag">c{clusterOf.get(x.id)}</span>}
              </li>
            ))}
          </ul>
          {!showAll && !query && visible.length > 50 && (
            <button className="ghost small" onClick={() => setShowAll(true)}>
              Show all {visible.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}
