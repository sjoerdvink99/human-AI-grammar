import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlignmentScore,
  ApproxMatch,
  AttributeConstraints,
  Correspondence,
  DatabaseOverview,
  Graph,
  Match,
  PrepareStatus,
} from '../shared/types';
import { assignCorrespondences, extractQueryGraph, filterMatches, isConnected } from '../shared/tools';
import { api } from './api';
import { QUERY_COLORS } from './colors';
import { layoutGraph } from './layout';
import { runApproximateSearch, type ApproxStep } from './approximate';
import { GraphView } from './components/GraphView';
import { OverviewView } from './components/OverviewView';
import { ResultsView } from './components/ResultsView';
import { DistributionView } from './components/DistributionView';
import { ComparisonView } from './components/ComparisonView';
import { ConstraintsPanel } from './components/ConstraintsPanel';
import { ApproximatePanel } from './components/ApproximatePanel';

type Tab = 'exact' | 'filtered' | 'approximate';

export default function App() {
  // ---- process 1 state
  const [graphDatabase, setGraphDatabase] = useState<Graph[]>([]);
  const [prepStatus, setPrepStatus] = useState<PrepareStatus>({ stage: 'idle', progress: 0 });
  const [databaseOverview, setDatabaseOverview] = useState<DatabaseOverview | null>(null);

  // ---- process 2 state
  const [sourceGraphId, setSourceGraphId] = useState<string | null>(null);
  const [queryRegion, setQueryRegion] = useState<string[]>([]);

  // ---- process 3 state (query_graph as submitted)
  const [submittedQuery, setSubmittedQuery] = useState<Graph | null>(null);
  const [searchStage, setSearchStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [matchingGraphs, setMatchingGraphs] = useState<Match[]>([]);
  const [alignmentScores, setAlignmentScores] = useState<AlignmentScore[]>([]);
  const [nodeCorrespondences, setNodeCorrespondences] = useState<Correspondence[]>([]);
  const [searched, setSearched] = useState(false);

  // ---- process 4 / 5 state
  const [tab, setTab] = useState<Tab>('exact');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [filteredMatches, setFilteredMatches] = useState<Match[] | null>(null);

  // ---- process 6 / 7 state
  const [approximateMode, setApproximateMode] = useState(false);
  const [maxSteps, setMaxSteps] = useState(3);
  const [approxSteps, setApproxSteps] = useState<ApproxStep[]>([]);
  const [approximateMatches, setApproximateMatches] = useState<ApproxMatch[]>([]);
  const [approximateAlignmentScores, setApproximateAlignmentScores] = useState<AlignmentScore[]>([]);
  const [approximateCorrespondences, setApproximateCorrespondences] = useState<Correspondence[]>([]);
  const [approxStage, setApproxStage] = useState<string | null>(null);
  const searchToken = useRef(0);

  // Process 1: load database and poll preparation status
  useEffect(() => {
    api.database().then(setGraphDatabase).catch((e) => setError(String(e)));
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await api.prepareStatus();
        setPrepStatus(r.status);
        if (r.overview) setDatabaseOverview(r.overview);
        if (r.status.stage !== 'ready' && r.status.stage !== 'error') timer = setTimeout(poll, 1500);
      } catch {
        timer = setTimeout(poll, 3000);
      }
    };
    poll();
    return () => clearTimeout(timer);
  }, []);

  const repreprare = async () => {
    await api.prepare(true);
    setDatabaseOverview(null);
    const poll = async () => {
      const r = await api.prepareStatus();
      setPrepStatus(r.status);
      if (r.overview) setDatabaseOverview(r.overview);
      if (r.status.stage !== 'ready' && r.status.stage !== 'error') setTimeout(poll, 1500);
    };
    poll();
  };

  const dbById = useMemo(() => new Map(graphDatabase.map((g) => [g.id, g])), [graphDatabase]);
  const sourceGraph = sourceGraphId ? dbById.get(sourceGraphId) ?? null : null;

  // Process 2: [tool extract] source_graph + query_region -> query_graph
  const queryGraph = useMemo(() => (sourceGraph && queryRegion.length ? extractQueryGraph(sourceGraph, queryRegion) : null), [sourceGraph, queryRegion]);
  const queryValid = !!queryGraph && queryGraph.nodes.length >= 2 && isConnected(queryGraph);

  const queryColors = useMemo(() => {
    const m: Record<string, string> = {};
    (submittedQuery ?? queryGraph)?.nodes.forEach((n, i) => (m[n.id] = QUERY_COLORS[i % QUERY_COLORS.length]));
    return m;
  }, [submittedQuery, queryGraph]);

  const selectSource = (id: string) => {
    setSourceGraphId(id);
    setQueryRegion([]);
  };

  // Process 6 + 7
  const runApproximate = useCallback(async (query: Graph, matches: Match[], token: number) => {
    setApproxSteps([]);
    setApproximateMatches([]);
    setApproximateCorrespondences([]);
    setApproximateAlignmentScores([]);
    setApproxStage('tool modify / model_1 match');
    try {
      const { steps, approximateMatches: acc } = await runApproximateSearch({
        query,
        matchingIds: matches.map((m) => m.graphId),
        maxSteps,
        match: async (q, exclude) => (await api.match(q, exclude)).matches,
        onStep: (s, a) => {
          if (token !== searchToken.current) return;
          setApproxSteps(s);
          setApproximateMatches(a);
          setApproxStage(`step ${s.length}: model_1 match on perturbed query`);
        },
      });
      if (token !== searchToken.current) return;
      // Process 7: [model_2 match] -> [tool assign] -> [tool translate]
      if (acc.length) {
        const queries = new Map(steps.map((s) => [s.query.id, s.query]));
        setApproxStage('model_2 match (approximate)');
        const { scores } = await api.align(acc.map((m) => ({ query: queries.get(m.queryId)!, graphId: m.graphId })));
        if (token !== searchToken.current) return;
        setApproximateAlignmentScores(scores);
        setApproxStage('tool assign (approximate)');
        const byGraph = new Map(acc.map((m) => [m.graphId, queries.get(m.queryId)!]));
        setApproximateCorrespondences(assignCorrespondences(scores, (gid) => byGraph.get(gid)!));
      }
      setApproxStage(null);
    } catch (e) {
      setApproxStage(null);
      setError(`Approximate search failed: ${(e as Error).message}`);
    }
  }, [maxSteps]);

  // Process 3: triggered when the user submits the pattern
  const search = async () => {
    if (!queryGraph || !queryValid) return;
    const token = ++searchToken.current;
    const query = queryGraph;
    setSubmittedQuery(query);
    setError(null);
    setSearched(false);
    setMatchingGraphs([]);
    setAlignmentScores([]);
    setNodeCorrespondences([]);
    setFilteredMatches(null);
    setSelectedMatchId(null);
    setApproxSteps([]);
    setApproximateMatches([]);
    setApproximateCorrespondences([]);
    setTab('exact');
    try {
      setSearchStage('model_1 match: retrieving graphs that contain the pattern');
      const { matches } = await api.match(query);
      if (token !== searchToken.current) return;
      setMatchingGraphs(matches);
      let corr: Correspondence[] = [];
      if (matches.length) {
        setSearchStage('model_2 match: scoring node correspondences');
        const { scores } = await api.align(matches.map((m) => ({ query, graphId: m.graphId })));
        if (token !== searchToken.current) return;
        setAlignmentScores(scores);
        setSearchStage('tool assign: resolving conflicting assignments');
        corr = assignCorrespondences(scores, query);
      }
      setNodeCorrespondences(corr);
      setSearchStage(null);
      setSearched(true);
      if (approximateMode) runApproximate(query, matches, token);
    } catch (e) {
      setSearchStage(null);
      setError(`Search failed: ${(e as Error).message}`);
    }
  };

  // Process 6 trigger: enabling approximate search
  const toggleApproximate = (on: boolean) => {
    setApproximateMode(on);
    if (on && searched && submittedQuery) {
      setTab('approximate');
      runApproximate(submittedQuery, matchingGraphs, searchToken.current);
    }
  };

  // Process 5: [tool select]
  const applyConstraints = (c: AttributeConstraints) => {
    setFilteredMatches(filterMatches(matchingGraphs, graphDatabase, c));
    setTab('filtered');
  };

  const shown: (Match | ApproxMatch)[] =
    tab === 'exact' ? matchingGraphs : tab === 'filtered' ? filteredMatches ?? [] : approximateMatches;
  const shownCorr = tab === 'approximate' ? approximateCorrespondences : nodeCorrespondences;

  // Process 4: comparison
  const selectedMatch = selectedMatchId ? dbById.get(selectedMatchId) : undefined;
  const selectedInfo = shown.find((m) => m.graphId === selectedMatchId);
  const comparisonQuery = (() => {
    if (!submittedQuery) return null;
    if (tab === 'approximate' && selectedInfo) {
      const st = approxSteps.find((s) => s.query.id === (selectedInfo as ApproxMatch).queryId);
      return st?.query ?? submittedQuery;
    }
    return submittedQuery;
  })();
  const removed = comparisonQuery && submittedQuery ? submittedQuery.nodes.filter((n) => !comparisonQuery.nodes.some((x) => x.id === n.id)) : [];
  const submittedSource = submittedQuery ? dbById.get(submittedQuery.id.match(/query\((\w+)\)/)?.[1] ?? '') : undefined;

  const ready = prepStatus.stage === 'ready' && !!databaseOverview;
  const categories = databaseOverview?.categoryCounts.map((c) => c.category) ?? [];
  const labels = databaseOverview?.labelCounts.map((l) => l.label) ?? [];

  return (
    <div className="app">
      <header>
        <h1>System X <small>example-based graph search</small></h1>
        <div className={'prep ' + prepStatus.stage.replace(/\s/g, '-')}>
          {prepStatus.stage === 'ready' ? (
            <>Database ready · {graphDatabase.length} graphs <button className="link" onClick={repreprare}>recompute</button></>
          ) : prepStatus.stage === 'error' ? (
            <>Preparation failed: {prepStatus.message} <button onClick={repreprare}>retry</button></>
          ) : (
            <><span className="spinner" /> Preparing database: {prepStatus.stage} {Math.round(prepStatus.progress * 100)}%</>
          )}
        </div>
      </header>
      {error && <div className="error" onClick={() => setError(null)}>{error} <small>(click to dismiss)</small></div>}
      <main>
        <section className="col left">
          <h2>1 · Database overview</h2>
          {databaseOverview ? (
            <OverviewView db={graphDatabase} overview={databaseOverview} selectedId={sourceGraphId} onSelect={selectSource} />
          ) : (
            <p className="empty">The graph database is being prepared: model_1 and model_2 precompute embeddings, then the overview is drawn.</p>
          )}
        </section>

        <section className="col centre">
          <h2>2 · Build a query</h2>
          {sourceGraph ? (
            <>
              <p className="hint">Drag to brush nodes of <b>{sourceGraph.id}</b> (shift-drag adds; click a node to toggle).</p>
              <GraphView
                graph={sourceGraph}
                size={320}
                selected={new Set(queryRegion)}
                highlight={Object.fromEntries(queryRegion.map((id) => [id, queryColors[id] ?? '#111']))}
                onBrush={(ids, add) => setQueryRegion(add ? [...new Set([...queryRegion, ...ids])] : ids)}
                onNodeClick={(id) => setQueryRegion(queryRegion.includes(id) ? queryRegion.filter((x) => x !== id) : [...queryRegion, id])}
              />
              <div className="query-box">
                <div>
                  <b>Query pattern</b>{' '}
                  {queryGraph ? `${queryGraph.nodes.length} nodes, ${queryGraph.edges.length} edges` : 'no nodes selected'}
                  {queryGraph && !queryValid && <div className="warn">Select at least 2 connected nodes.</div>}
                </div>
                {queryGraph && (
                  <GraphView graph={queryGraph} size={120} positions={layoutGraph(sourceGraph)} highlight={Object.fromEntries(queryGraph.nodes.map((n) => [n.id, queryColors[n.id]]))} />
                )}
                <div className="actions">
                  <button className="primary" disabled={!ready || !queryValid || !!searchStage} onClick={search}>Search database</button>
                  {queryRegion.length > 0 && <button onClick={() => setQueryRegion([])}>Clear</button>}
                </div>
              </div>
            </>
          ) : (
            <p className="empty">Pick an example graph in the overview.</p>
          )}
          {searched && (
            <>
              <ConstraintsPanel categories={categories} labels={labels} onApply={applyConstraints}
                onClear={() => { setFilteredMatches(null); setTab('exact'); }} active={filteredMatches != null} />
              <ApproximatePanel enabled={approximateMode} maxSteps={maxSteps} onToggle={toggleApproximate} onMaxSteps={setMaxSteps}
                steps={approxSteps} stage={approxStage} canRun={searched && !approxStage} />
            </>
          )}
        </section>

        <section className="col right">
          <h2>3 · Results</h2>
          {searchStage && <p className="stage"><span className="spinner" /> {searchStage}</p>}
          {!submittedQuery && !searchStage && <p className="empty">Submit a query pattern to retrieve matching graphs.</p>}
          {selectedMatch && comparisonQuery && (
            <ComparisonView
              query={comparisonQuery}
              queryPositions={submittedSource ? layoutGraph(submittedSource) : undefined}
              match={selectedMatch}
              info={selectedInfo}
              correspondences={shownCorr}
              queryColors={queryColors}
              removedNodes={removed}
              onClose={() => setSelectedMatchId(null)}
            />
          )}
          {searched && (
            <>
              <div className="tabs">
                <button className={tab === 'exact' ? 'on' : ''} onClick={() => setTab('exact')}>Matches ({matchingGraphs.length})</button>
                <button className={tab === 'filtered' ? 'on' : ''} disabled={filteredMatches == null} onClick={() => setTab('filtered')}>
                  Filtered ({filteredMatches?.length ?? '–'})
                </button>
                <button className={tab === 'approximate' ? 'on' : ''} disabled={!approximateMode && !approximateMatches.length} onClick={() => setTab('approximate')}>
                  Approximate ({approximateMatches.length})
                </button>
                <span className="legend-note">ring colour = corresponding query node · bar = model_1 confidence</span>
              </div>
              <ResultsView
                matches={shown}
                db={graphDatabase}
                correspondences={shownCorr}
                queryColors={queryColors}
                selectedId={selectedMatchId}
                onSelect={setSelectedMatchId}
                emptyText={
                  tab === 'exact' ? 'No graphs were predicted to contain this pattern. Try approximate search.'
                    : tab === 'filtered' ? 'No matches satisfy the constraints.'
                    : approxStage ? 'Searching…' : 'No additional approximate matches.'
                }
              />
              {tab !== 'approximate' && databaseOverview && shown.length > 0 && (
                <>
                  <h3 className="sub">Result distribution</h3>
                  <DistributionView matches={shown} db={graphDatabase} overview={databaseOverview} selectedId={selectedMatchId} onSelect={setSelectedMatchId} />
                </>
              )}
              <details className="raw">
                <summary>alignment scores & node correspondences (tables)</summary>
                <table className="corr">
                  <thead><tr><th>graph</th><th>query node</th><th>target node</th><th>score</th><th>assigned</th></tr></thead>
                  <tbody>
                    {(tab === 'approximate' ? approximateAlignmentScores : alignmentScores).map((s, i) => (
                      <tr key={i}>
                        <td>{s.graphId}</td><td>{s.queryNode}</td><td>{s.targetNode}</td><td>{s.score.toFixed(2)}</td>
                        <td>{shownCorr.some((c) => c.graphId === s.graphId && c.queryNode === s.queryNode && c.targetNode === s.targetNode) ? '✓' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
