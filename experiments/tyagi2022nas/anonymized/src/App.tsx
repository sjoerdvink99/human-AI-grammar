import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { AppState, currentGraph, initialState, reducer } from './state';
import { Dataset } from './lib/datasets';
import { edgeCount } from './lib/graph';
import { makeRng } from './lib/random';
import { Scorer } from './lib/scoring';
import { selectInitialGraph, trainModel } from './lib/process1';
import { defaultConfig, evaluatePopulation, initialPopulation, nextGeneration, stats } from './lib/process2';
import { generateLandscapeGraphs, matchGraphs, projectMDS } from './lib/process3';
import { Rect, breedFromGraphs, decodeAll, graphsInRegion } from './lib/process4';
import { applyConsensus, edgeFrequency } from './lib/process5';
import { Criterion, criteria, evaluateGraph, pickGraph } from './lib/process6';
import { DatasetPicker } from './components/DatasetPicker';
import { GraphEditor } from './components/GraphEditor';
import { GraphView } from './components/GraphView';
import { HistoryChart, Histogram } from './components/Charts';
import { LandscapeView } from './components/LandscapeView';
import { EdgeFrequencyMatrix } from './components/EdgeFrequencyMatrix';

const tick = () => new Promise((r) => setTimeout(r, 0));

export default function App() {
  const [s, dispatch] = useReducer(reducer, initialState);
  const graph = currentGraph(s);
  const stateRef = useRef<AppState>(s);
  stateRef.current = s;
  const err = (m: string) => dispatch({ type: 'message', message: m });

  // ---------- Process 1 ----------
  const chooseDataset = (d: Dataset) => dispatch({ type: 'selectDataset', dataset: d, initialGraph: selectInitialGraph(d) });
  const train = () => {
    if (!s.dataset || !graph) return;
    const { model, evaluation } = trainModel(s.dataset, graph);
    dispatch({ type: 'trained', model, evaluation, graph });
  };
  const trainedIsCurrent = !!s.trainedGraph && s.trainedGraph === graph;

  // ---------- Process 2 (loop checked in code: stops after cfg.generations rounds) ----------
  const evolve = useCallback(async () => {
    const st = stateRef.current;
    if (!st.dataset || !st.model || !st.trainedGraph) return;
    const cfg = defaultConfig;
    const rng = makeRng(Date.now() & 0xffffffff);
    const scorer = new Scorer(st.dataset.rows);
    const nodes = st.dataset.columns;
    dispatch({ type: 'evolveStart' });
    await tick();
    let pop = initialPopulation(st.model, nodes, cfg, rng); // generate r6_1 + translate → r7
    for (let gen = 0; ; gen++) {
      pop = evaluatePopulation(pop, scorer, st.trainedGraph); // evaluate → r8, evaluate → r9
      dispatch({ type: 'evolveRound', population: pop, stats: stats(pop, gen) });
      if (gen >= cfg.generations) break;
      pop = nextGeneration(pop, nodes, cfg, rng); // select, compose, modify, translate, compose
      await tick();
    }
    dispatch({ type: 'evolveEnd' });
  }, []);

  // ---------- Process 3 (continues from process 2: runs when an evaluated population is ready) ----------
  const buildLandscape = useCallback(() => {
    const st = stateRef.current;
    if (!st.trainedGraph) return;
    const rng = makeRng(7);
    const graphs = generateLandscapeGraphs(st.trainedGraph, 180, rng);
    const table = matchGraphs(graphs, st.trainedGraph);
    const positions = projectMDS(table);
    dispatch({ type: 'landscape', landscape: { graphs, table, positions, reference: st.trainedGraph } });
  }, []);
  useEffect(() => {
    if (!s.evolving && s.population.length && !s.landscape) buildLandscape();
  }, [s.evolving, s.population.length, s.landscape, buildLandscape]);

  // ---------- Process 4 ----------
  const onBrush = (rect: Rect | null) => {
    if (!rect || !s.landscape) return dispatch({ type: 'brush', rect: null, brushed: [], bred: [] });
    const brushed = graphsInRegion(s.landscape.positions, rect); // r21
    const r6_2 = breedFromGraphs(brushed.map((i) => s.landscape!.graphs[i]), 8, defaultConfig, makeRng(Date.now() & 0xffff));
    const bred = decodeAll(r6_2, s.landscape.reference.nodes, defaultConfig.threshold); // r22
    dispatch({ type: 'brush', rect, brushed, bred });
  };

  // ---------- Process 5 ----------
  const freq = useMemo(() => (s.population.length && !s.evolving ? edgeFrequency(s.population.map((p) => p.graph)) : null), [s.population, s.evolving]);
  const applyCells = () => {
    if (!freq || !graph) return;
    const { graph: g, rejected } = applyConsensus(graph, freq, s.consensusCells);
    const msg = rejected.length ? `Skipped ${rejected.map(([i, j]) => `${g.nodes[i]} → ${g.nodes[j]}`).join(', ')} (would create a cycle).` : undefined;
    dispatch({ type: 'newGraphVersion', graph: g, message: msg });
  };

  // ---------- Process 6 ----------
  const choose = (c: Criterion) => {
    const graphs = s.population.map((p) => p.graph);
    const index = pickGraph(graphs, s.population.map((p) => p.fit), c);
    dispatch({ type: 'pick', criterion: c, picked: { index, graph: graphs[index], evaluation: evaluateGraph(graphs[index]) } });
  };

  const top = [...s.population].sort((a, b) => b.fit - a.fit).slice(0, 8);
  const ready = s.population.length > 0 && !s.evolving;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <p>Explore causal graphs for a table: draft a graph, fit it, evolve alternatives, and compare them.</p>
      </header>
      {s.message && (
        <div className="message" onClick={() => dispatch({ type: 'message', message: null })}>
          {s.message} <span className="muted">(click to dismiss)</span>
        </div>
      )}

      <section className="panel">
        <h2><span className="num">1</span> Choose a dataset</h2>
        <DatasetPicker datasets={s.datasets} selected={s.dataset} onSelect={chooseDataset} onAdd={(d) => dispatch({ type: 'addDataset', dataset: d })} onError={err} />
      </section>

      {s.dataset && graph && (
        <section className="panel">
          <h2><span className="num">1</span> Edit your graph and train</h2>
          <div className="versions">
            Versions: {s.graphVersions.map((v, k) => (
              <span key={k} className={`version ${k === s.graphVersions.length - 1 ? 'current' : ''}`}>{v.label} ({edgeCount(v.graph)} edges)</span>
            ))}
          </div>
          <p className="muted">The initial graph (r3_1) links columns with a partial correlation above 0.1, oriented in column order. Fix the directions you know.</p>
          <div className="row">
            <GraphEditor graph={graph} weights={trainedIsCurrent ? s.model?.weights : null} onChange={(g) => dispatch({ type: 'editGraph', graph: g })} onError={err} />
            <div className="side">
              <button className="primary" onClick={train} disabled={s.evolving}>{s.model ? 'Retrain on current graph' : 'Train model'}</button>
              {s.trainEvaluation && (
                <div className={`train-eval ${trainedIsCurrent ? '' : 'stale'}`}>
                  <h3>Fit of trained graph (r5)</h3>
                  {!trainedIsCurrent && <p className="warn">Graph changed since training — retrain to update.</p>}
                  <p>Score (−BIC/N): <b>{s.trainEvaluation.score.toFixed(3)}</b></p>
                  <table className="bars">
                    <tbody>
                      {s.trainEvaluation.r2.map((v, j) => (
                        <tr key={j}>
                          <td>{s.dataset!.columns[j]}</td>
                          <td><div className="bar" style={{ width: `${Math.max(0, v) * 140}px` }} /></td>
                          <td>R² {v.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="muted">Edge labels show the fitted coefficients (r4).</p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {s.model && (
        <section className="panel">
          <h2><span className="num">2</span> Evolve alternative graphs</h2>
          <p className="muted">
            A genetic algorithm seeded from the trained weights: {defaultConfig.populationSize} graphs, {defaultConfig.generations} generations, scored by data fit (r8) and agreement with your trained graph (r9).
          </p>
          <button className="primary" onClick={evolve} disabled={s.evolving}>{s.evolving ? `Evolving… generation ${s.history.length - 1}` : s.population.length ? 'Run evolution again' : 'Run evolution'}</button>
          {s.population.length > 0 && (
            <div className="row">
              <div>
                <HistoryChart history={s.history} />
                <div className="row">
                  <Histogram values={s.population.map((p) => p.fit)} label="data fit r8 (−BIC/N)" marker={s.trainEvaluation?.score} />
                  <Histogram values={s.population.map((p) => p.agree)} label="agreement r9" />
                </div>
              </div>
              <div className="gallery">
                {top.map((p) => (
                  <figure key={p.id} className="thumb">
                    <GraphView graph={p.graph} size={90} compare={s.trainedGraph} />
                    <figcaption>fit {p.fit.toFixed(3)}<br />agree {p.agree.toFixed(2)} · {edgeCount(p.graph)}e</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {ready && s.landscape && (
        <section className="panel">
          <h2><span className="num">3</span> Graph landscape</h2>
          <p className="muted">Graphs within a few edits of your trained graph, placed by edge similarity (MDS). Click a point to view it; drag a rectangle to breed new graphs from that region.</p>
          <div className="row">
            <LandscapeView
              positions={s.landscape.positions}
              shd={s.landscape.table.shd}
              picked={s.landscapePick}
              brushed={s.brushed}
              brush={s.brush}
              onPick={(i) => dispatch({ type: 'landscapePick', index: i })}
              onBrush={onBrush}
            />
            <div className="side">
              <Histogram values={s.population.map((p) => p.fit)} label="population fit r8 for reference" />
              {s.landscapePick !== null && (
                <div>
                  <h3>{s.landscapePick === 0 ? 'Your graph' : `Graph #${s.landscapePick}`} (r19)</h3>
                  <GraphView graph={s.landscape.graphs[s.landscapePick]} compare={s.landscape.reference} size={300} />
                  <p className="muted"><span className="key added">green</span> not in yours · <span className="key missing">red dashed</span> yours only · SHD {s.landscape.table.shd[s.landscapePick]}</p>
                </div>
              )}
            </div>
          </div>
          {s.brush && (
            <div>
              <h3><span className="num small">4</span> Bred from {s.brushed.length} graphs in the region (r22)</h3>
              {s.bred.length === 0 ? <p className="muted">No graphs inside the region.</p> : (
                <div className="gallery wide">
                  {s.bred.map((g, k) => (
                    <figure key={k} className="thumb">
                      <GraphView graph={g} size={110} compare={s.landscape!.reference} />
                      <figcaption>{edgeCount(g)} edges</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {ready && freq && graph && (
        <section className="panel">
          <h2><span className="num">5</span> Edge consensus</h2>
          <p className="muted">Percentage of population graphs containing each edge (r23). Outlined cells are in your current graph; red text marks disagreement with the majority. Click cells, then apply the consensus to them.</p>
          <div className="row">
            <EdgeFrequencyMatrix freq={freq} graph={graph} selected={s.consensusCells} onToggle={(cell) => dispatch({ type: 'toggleCell', cell })} />
            <div className="side">
              <Histogram values={s.population.map((p) => p.agree)} label="agreement r9 of population" />
              <p>{s.consensusCells.length} edge(s) selected</p>
              <button className="primary" disabled={!s.consensusCells.length} onClick={applyCells}>Apply consensus to my graph</button>
              <button disabled={!s.consensusCells.length} onClick={() => dispatch({ type: 'clearCells' })}>Clear</button>
              <p className="muted">Creates a new graph version (shown in section 1). Retrain to evolve from it.</p>
            </div>
          </div>
        </section>
      )}

      {ready && (
        <section className="panel">
          <h2><span className="num">6</span> Pick a final graph</h2>
          <div className="criteria">
            {criteria.map((c) => (
              <button key={c.value} className={s.criterion === c.value ? 'active' : ''} onClick={() => choose(c.value)} title={c.help}>
                {c.label}
                <small>{c.help}</small>
              </button>
            ))}
          </div>
          {s.picked && (
            <div className="row">
              <GraphView graph={s.picked.graph} size={320} />
              <table className="metrics">
                <caption>Evaluation (r27)</caption>
                <tbody>
                  <tr><td>Edges</td><td>{s.picked.evaluation.edges}</td></tr>
                  <tr><td>Density</td><td>{s.picked.evaluation.density.toFixed(2)}</td></tr>
                  <tr><td>Max in-degree</td><td>{s.picked.evaluation.maxInDegree}</td></tr>
                  <tr><td>Longest path</td><td>{s.picked.evaluation.longestPath}</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
