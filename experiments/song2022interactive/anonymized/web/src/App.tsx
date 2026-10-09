import { useEffect, useMemo, useState } from 'react';
import type { Alignment, Graph, NodeScore, QueryGraph, Rect } from '../../shared/types.ts';
import { assignAlignment, componentCount, extractQuery, projectEmbeddings } from '../../shared/tools.ts';
import { api, type Process1State } from './api.ts';
import { AlignmentMatrix } from './views/AlignmentMatrix.tsx';
import { EmbeddingScatter } from './views/EmbeddingScatter.tsx';
import { FilterPanel } from './views/FilterPanel.tsx';
import { GraphBrush } from './views/GraphBrush.tsx';
import { GraphDraw, layout } from './views/GraphDraw.tsx';
import { GrowPanel } from './views/GrowPanel.tsx';
import { MatchDetail } from './views/MatchDetail.tsx';
import { MatchGallery, queryColors } from './views/MatchGallery.tsx';

type Tab = 'detail' | 'filter' | 'grow';

export default function App() {
  // Process 1 state (r1, r2, r3) lives on the server; r4 is derived here.
  const [p1, setP1] = useState<Process1State | null>(null);
  // Process 2
  const [r5, setR5] = useState<Graph | null>(null);
  const [r6, setR6] = useState<Rect | null>(null);
  const [r7, setR7] = useState<QueryGraph | null>(null);
  // Process 3
  const [r8, setR8] = useState<Graph[] | null>(null);
  const [r9, setR9] = useState<NodeScore[] | null>(null);
  const [r10, setR10] = useState<Alignment[] | null>(null);
  const [searched, setSearched] = useState<QueryGraph | null>(null); // r7 that r8–r10 belong to
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Process 4
  const [r13, setR13] = useState<Graph | null>(null);
  const [tab, setTab] = useState<Tab>('detail');

  // Process 1 is started by the server; poll until r2 and r3 exist.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const s = await api.process1();
        if (!alive) return;
        setP1(s);
        if (s.status.r2 === 'pending' || s.status.r3 === 'pending') setTimeout(tick, 2000);
      } catch {
        setTimeout(tick, 3000);
      }
    };
    tick();
    return () => {
      alive = false;
    };
  }, []);

  // P1 [tool translate] r2 → r4
  const r4 = useMemo(() => (p1?.r2 ? projectEmbeddings(p1.r2) : null), [p1?.r2]);
  const p1Ready = p1?.status.r2 === 'done' && p1?.status.r3 === 'done';

  // P2 [tool extract] r5 + r6 → r7
  function onBrush(rect: Rect) {
    if (!r5) return;
    setR6(rect);
    const q = extractQuery(r5, layout(r5), rect);
    setR7(q.nodes.length ? q : null);
  }

  // Process 3, triggered by "Search"
  async function search() {
    if (!r7 || !p1) return;
    setError(null);
    setR8(null);
    setR9(null);
    setR10(null);
    setR13(null);
    try {
      setBusy('model_1 matching the pattern against the collection…');
      const { matches } = await api.model1Match(r7); // [model_1 match] r7 + r1 + r2 → r8
      const conf = new Map(matches.map((m) => [m.graphId, m.confidence]));
      const graphs = p1.r1.filter((g) => conf.has(g.id)).sort((a, b) => conf.get(b.id)! - conf.get(a.id)!);
      setR8(graphs);
      setSearched(r7);
      setBusy(`model_2 aligning pattern nodes in ${graphs.length} matches…`);
      const { scores } = await api.model2Match(r7, graphs.map((g) => g.id)); // [model_2 match] r7 + r8 + r3 → r9
      setR9(scores);
      setR10(assignAlignment(scores)); // [tool assign] r9 → r10
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  }

  const matchedIds = useMemo(() => (r8 ? new Set(r8.map((g) => g.id)) : undefined), [r8]);
  const staleQuery = searched && r7 && searched !== r7;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">graph pattern search over a graph collection</span>
        <span className="status">
          {p1 && (
            <>
              {p1.r1.length} graphs · graph embeddings (model_1): <b>{p1.status.r2}</b> · node embeddings (model_2):{' '}
              <b>{p1.status.r3}</b>
              {(p1.status.r2 === 'error' || p1.status.r3 === 'error') && (
                <button className="secondary" onClick={() => api.retryProcess1().then(() => location.reload())}>
                  retry
                </button>
              )}
            </>
          )}
        </span>
      </header>
      {p1?.status.error && <p className="error">{p1.status.error}</p>}

      <main>
        {/* Column 1: collection (r4) and pattern selection (r5, r6) */}
        <section className="col">
          <h2>1 · Collection overview</h2>
          {!r4 ? (
            <p className="loading">model_1 is embedding {p1?.r1.length ?? ''} graphs…</p>
          ) : (
            <EmbeddingScatter
              r1={p1!.r1}
              r4={r4}
              selectedId={r5?.id}
              matchedIds={matchedIds}
              onSelect={(g) => {
                setR5(g);
                setR6(null);
                setR7(null);
              }}
            />
          )}
          <h2>2 · Select a pattern</h2>
          {r5 ? (
            <>
              <p className="muted">
                {r5.id} · {r5.name} — drag a rectangle around the nodes of your pattern.
              </p>
              <GraphBrush r5={r5} r6={r6} onBrush={onBrush} />
            </>
          ) : (
            <p className="muted">Click a graph in the overview.</p>
          )}
        </section>

        {/* Column 2: query (r7) and matches (r11, r12) */}
        <section className="col wide">
          <h2>3 · Query pattern &amp; matches</h2>
          <div className="row">
            {r7 ? (
              <GraphDraw graph={r7} width={130} height={130} highlight={queryColors(r7)} showIds />
            ) : (
              <div className="placeholder">no pattern</div>
            )}
            <div>
              {r7 && (
                <p>
                  {r7.nodes.length} nodes, {r7.edges.length} edges
                  {componentCount(r7) > 1 && <span className="warn"> · pattern is disconnected</span>}
                </p>
              )}
              <button onClick={search} disabled={!r7 || !p1Ready || !!busy}>
                Search collection
              </button>
              {!p1Ready && <p className="muted">waiting for embeddings (process 1)…</p>}
              {staleQuery && <p className="warn">Pattern changed — search again to update the matches.</p>}
            </div>
          </div>
          {busy && <p className="loading">{busy}</p>}
          {error && <p className="error">{error}</p>}
          {r8 && searched && (
            <>
              <h3>
                Matches ({r8.length}) {r10 ? '' : '— aligning…'}
              </h3>
              <MatchGallery
                graphs={r8}
                query={searched}
                alignment={r10 ?? undefined}
                selectedId={r13?.id}
                onSelect={(g) => {
                  setR13(g);
                  setTab('detail');
                }}
              />
              {r10 && r8.length > 0 && (
                <>
                  <h3>Alignment matrix</h3>
                  <AlignmentMatrix r7={searched} r8={r8} r10={r10} />
                  <details>
                    <summary className="muted">node scores from model_2 ({r9?.length} rows)</summary>
                    <table className="plain small">
                      <tbody>
                        {r9?.map((s, i) => (
                          <tr key={i}>
                            <td>{s.graphId}</td>
                            <td>{s.queryNode}</td>
                            <td>{s.targetNode}</td>
                            <td>{s.score.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </>
              )}
            </>
          )}
        </section>

        {/* Column 3: detail (P4), filter (P5), grow (P6+P7) */}
        <section className="col">
          <nav className="tabs">
            {(['detail', 'filter', 'grow'] as Tab[]).map((t) => (
              <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'detail' ? '4 · Inspect match' : t === 'filter' ? '5 · Filter matches' : '6 · Grow pattern'}
              </button>
            ))}
          </nav>
          {!r8 || !searched ? (
            <p className="muted">Search for a pattern first.</p>
          ) : tab === 'detail' ? (
            r13 && r10 ? (
              <MatchDetail r7={searched} r13={r13} r10={r10} />
            ) : (
              <p className="muted">Click a match in the gallery.</p>
            )
          ) : tab === 'filter' ? (
            <FilterPanel key={searched.nodes.length + ':' + r8.length} r8={r8} />
          ) : (
            <GrowPanel key={r8.map((g) => g.id).join()} r7={searched} r8={r8} />
          )}
        </section>
      </main>
    </div>
  );
}
