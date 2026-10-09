import { useEffect, useMemo, useState } from 'react';
import { api, type DatabaseResponse } from './api';
import { GraphView } from './GraphView';
import { graphLayout } from './layout';
import { OverviewView } from './OverviewView';
import { ResultsGrid } from './ResultsGrid';
import { DistributionView } from './DistributionView';
import { ComparisonView } from './ComparisonView';
import { FilterPanel } from './FilterPanel';
import { ApproximatePanel } from './ApproximatePanel';
import { extractQueryGraph, type Point } from '../shared/extract';
import { selectMatches } from '../shared/filter';
import { buildComparisonView, buildResultDistribution, buildResultsView } from '../shared/views';
import type { ApproximateMode, AttributeConstraints, Correspondence, Match, QueryGraph, SearchResult } from '../shared/types';

type Tab = 'matches' | 'filtered' | 'approximate';

interface ApproxState {
  perturbedQueries: QueryGraph[];
  finalQuery: QueryGraph;
  matches: Match[]; // approximate_matches_1
  correspondences: Correspondence[] | null; // approximate_correspondences_1 (null while Process 7 runs)
}

export default function App() {
  const [data, setData] = useState<DatabaseResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Process 2 state
  const [sourceGraphId, setSourceGraphId] = useState<string | null>(null); // source_graph_1
  const [queryRegion, setQueryRegion] = useState<Point[] | null>(null); // query_region_1
  const [queryGraph, setQueryGraph] = useState<QueryGraph | null>(null); // query_graph_1

  // Process 3/4 state
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null); // selected_match_1

  // Process 5 state
  const [constraints, setConstraints] = useState<AttributeConstraints | null>(null); // attribute_constraints_1

  // Process 6/7 state
  const [approxMode, setApproxMode] = useState<ApproximateMode>('drop_edge'); // approximate_mode_1
  const [approx, setApprox] = useState<ApproxState | null>(null);
  const [approxBusy, setApproxBusy] = useState(false);
  const [approxProgress, setApproxProgress] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>('matches');

  // Load graph_database_1 and poll Process 1 until it has finished.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await api.database();
        setData(d);
        setLoadError(null);
        if (d.status.phase !== 'ready' && d.status.phase !== 'error') timer = setTimeout(load, 2000);
      } catch (e) {
        setLoadError((e as Error).message);
        timer = setTimeout(load, 3000);
      }
    };
    void load();
    return () => clearTimeout(timer);
  }, []);

  const dbMap = useMemo(() => new Map((data?.graphDatabase ?? []).map((g) => [g.id, g])), [data]);
  const sourceGraph = sourceGraphId ? dbMap.get(sourceGraphId) ?? null : null;
  const scenes = useMemo(() => [...new Set((data?.graphDatabase ?? []).map((g) => g.scene))], [data]);
  const labels = useMemo(() => [...new Set((data?.graphDatabase ?? []).flatMap((g) => g.nodes.map((n) => n.label)))].sort(), [data]);
  const ready = data?.status.phase === 'ready';

  const resetResults = () => {
    setSearch(null);
    setSelectedMatchId(null);
    setConstraints(null);
    setApprox(null);
    setApproxProgress(null);
    setTab('matches');
  };

  // [human select] source graph
  const selectSource = (id: string) => {
    setSourceGraphId(id);
    setQueryRegion(null);
    setQueryGraph(null);
    resetResults();
  };

  // [human select] query region -> [tool extract] query graph
  const onLasso = (poly: Point[]) => {
    if (!sourceGraph) return;
    setQueryRegion(poly);
    const q = extractQueryGraph(sourceGraph, graphLayout(sourceGraph), poly);
    setQueryGraph(q.nodes.length ? q : null);
    resetResults();
  };

  // Process 3
  const runSearch = async () => {
    if (!queryGraph) return;
    setSearching(true);
    setError(null);
    resetResults();
    try {
      setSearch(await api.search(queryGraph));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };

  // Process 6, then Process 7 (no human step between them)
  const runApproximate = async () => {
    if (!search) return;
    setApproxBusy(true);
    setError(null);
    setTab('approximate');
    setApprox(null);
    setApproxProgress('Process 6: relaxing the query and matching again (model_1)…');
    try {
      const r = await api.approximate(search.query, search.matches, approxMode);
      setApprox({ perturbedQueries: r.perturbedQueries, finalQuery: r.finalQuery, matches: r.matches, correspondences: null });
      setApproxProgress(`Found ${r.matches.filter((m) => (m.round ?? 0) > 0).length} new graphs in ${r.rounds.length} round(s). Process 7: aligning nodes (model_2)…`);
      const a = await api.approximateAlign(r.finalQuery, r.matches);
      setApprox({ perturbedQueries: r.perturbedQueries, finalQuery: r.finalQuery, matches: r.matches, correspondences: a.correspondences });
      setApproxProgress(null);
    } catch (e) {
      setError((e as Error).message);
      setApproxProgress(null);
    } finally {
      setApproxBusy(false);
    }
  };

  // Tool translate steps (deterministic view builders)
  const resultsView = useMemo(
    () => (search ? buildResultsView(search.query, search.matches, dbMap, search.correspondences) : []),
    [search, dbMap],
  );
  const resultDistribution = useMemo(() => (search ? buildResultDistribution(search.matches, dbMap) : []), [search, dbMap]);
  const filteredMatches = useMemo(
    () => (search && constraints ? selectMatches(constraints, search.matches, dbMap, search.correspondences) : null),
    [search, constraints, dbMap],
  );
  const filteredResultsView = useMemo(
    () => (search && filteredMatches ? buildResultsView(search.query, filteredMatches, dbMap, search.correspondences) : []),
    [search, filteredMatches, dbMap],
  );
  const approximateResultsView = useMemo(
    () => (approx ? buildResultsView(approx.finalQuery, approx.matches, dbMap, approx.correspondences ?? []) : []),
    [approx, dbMap],
  );
  const selectedMatch = selectedMatchId ? dbMap.get(selectedMatchId) : undefined;
  const comparisonView = useMemo(
    () => (search && selectedMatch ? buildComparisonView(search.query, selectedMatch, search.correspondences) : null),
    [search, selectedMatch],
  );
  const matchIds = useMemo(() => new Set(search?.matches.map((m) => m.graphId) ?? []), [search]);

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">— query graphs by example</span></h1>
        <Status phase={data?.status.phase} error={data?.status.error ?? loadError} onRetry={async () => { await api.preprocess(); location.reload(); }} />
      </header>

      <main>
        <section className="left">
          <div className="panel">
            <h3>1 · Database overview</h3>
            <p className="muted small">Each point is a graph, placed by its model_1 embedding. Click one to use it as the source of your query.</p>
            {ready && data ? (
              <OverviewView points={data.databaseOverview} db={data.graphDatabase} selected={sourceGraphId} onSelect={selectSource} highlightIds={matchIds} />
            ) : (
              <p className="muted">Waiting for the database to be embedded…</p>
            )}
          </div>

          <div className="panel">
            <h3>2 · Draw your query</h3>
            {sourceGraph ? (
              <>
                <p className="muted small">Drag a lasso around the nodes you want to search for in <b>{sourceGraph.id}</b>.</p>
                <GraphView
                  nodes={sourceGraph.nodes}
                  edges={sourceGraph.edges}
                  positions={graphLayout(sourceGraph)}
                  size={380}
                  showLabels
                  onLasso={onLasso}
                  region={queryRegion ?? undefined}
                  highlight={Object.fromEntries((queryGraph?.nodes ?? []).map((n) => [n.id, '#222']))}
                />
                {queryRegion && !queryGraph && <p className="warn">No nodes inside the lasso — try again.</p>}
              </>
            ) : (
              <p className="muted">Pick a graph in the overview first.</p>
            )}
          </div>

          {queryGraph && sourceGraph && (
            <div className="panel">
              <h3>Query graph</h3>
              <div className="query-row">
                <GraphView nodes={queryGraph.nodes} edges={queryGraph.edges} positions={graphLayout(sourceGraph)} size={160} showLabels />
                <div>
                  <p className="small">{queryGraph.nodes.length} nodes, {queryGraph.edges.length} edges</p>
                  <p className="small muted">{queryGraph.nodes.map((n) => n.label).join(', ')}</p>
                  <button className="primary" onClick={runSearch} disabled={searching || !ready}>{searching ? 'Searching…' : 'Search database'}</button>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="right">
          {error && <p className="error">{error}</p>}
          {searching && (
            <div className="panel loading">
              <div className="spinner" /> model_1 is finding graphs that contain the query, then model_2 aligns their nodes. This can take a minute.
            </div>
          )}
          {!search && !searching && <div className="panel muted">Results appear here after you search.</div>}

          {search && (
            <>
              <div className="tabs">
                <button className={tab === 'matches' ? 'on' : ''} onClick={() => setTab('matches')}>Matches ({search.matches.length})</button>
                {filteredMatches && <button className={tab === 'filtered' ? 'on' : ''} onClick={() => setTab('filtered')}>Filtered ({filteredMatches.length})</button>}
                {(approx || approxBusy) && <button className={tab === 'approximate' ? 'on' : ''} onClick={() => setTab('approximate')}>Approximate ({approx?.matches.length ?? '…'})</button>}
              </div>

              <div className="results-layout">
                <div className="results-main">
                  {tab === 'matches' && (
                    <>
                      <div className="panel">
                        <h3>Results</h3>
                        <p className="muted small">Rings show which nodes correspond to the query nodes (same colours as in the query). Click a graph to compare.</p>
                        <ResultsGrid cards={resultsView} selected={selectedMatchId} onSelect={setSelectedMatchId} emptyText="No graph contains this query." />
                      </div>
                      <div className="panel">
                        <h3>Result distribution</h3>
                        <DistributionView dists={resultDistribution} />
                      </div>
                    </>
                  )}
                  {tab === 'filtered' && (
                    <div className="panel">
                      <h3>Filtered results</h3>
                      <ResultsGrid cards={filteredResultsView} selected={selectedMatchId} onSelect={setSelectedMatchId} emptyText="No match satisfies these constraints." />
                    </div>
                  )}
                  {tab === 'approximate' && (
                    <div className="panel">
                      <h3>Approximate results</h3>
                      {approx && (
                        <div className="perturbations">
                          {approx.perturbedQueries.map((q, i) => (
                            <div key={i} className="pq">
                              {sourceGraph && <GraphView nodes={q.nodes} edges={q.edges} positions={graphLayout(sourceGraph)} size={110} />}
                              <span className="small">perturbed_query_{i + 1}: {q.perturbations?.at(-1)}</span>
                            </div>
                          ))}
                          {approx.perturbedQueries.length === 0 && <p className="muted small">The query could not be relaxed further in this mode.</p>}
                        </div>
                      )}
                      {approxProgress && <p className="progress"><span className="spinner inline" /> {approxProgress}</p>}
                      {approx && (
                        <ResultsGrid
                          cards={[...approximateResultsView].sort((a, b) => (b.match.round ?? 0) - (a.match.round ?? 0))}
                          emptyText="No approximate matches found."
                        />
                      )}
                    </div>
                  )}
                  {comparisonView && selectedMatch && sourceGraph && tab !== 'approximate' && (
                    <div className="panel">
                      <ComparisonView view={comparisonView} source={sourceGraph} onClose={() => setSelectedMatchId(null)} />
                    </div>
                  )}
                </div>
                <aside className="results-side">
                  <FilterPanel
                    scenes={scenes}
                    labels={labels}
                    active={!!constraints}
                    onApply={(c) => { setConstraints(c); setTab('filtered'); }}
                    onClear={() => { setConstraints(null); setTab('matches'); }}
                  />
                  <ApproximatePanel mode={approxMode} setMode={setApproxMode} onRun={runApproximate} busy={approxBusy} progress={approxBusy ? approxProgress : null} />
                </aside>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function Status({ phase, error, onRetry }: { phase?: string; error: string | null; onRetry: () => void }) {
  if (!phase) return <span className="status">connecting…</span>;
  if (phase === 'ready') return <span className="status ok">database embedded ✓</span>;
  if (phase === 'error')
    return (
      <span className="status bad">
        embedding failed: {error} <button onClick={onRetry}>Retry</button>
      </span>
    );
  return <span className="status"><span className="spinner inline" /> preparing database: {phase}…</span>;
}
