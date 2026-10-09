import { useEffect, useMemo, useState } from 'react';
import { api, DatasetResponse } from './api.ts';
import { buildBeamTree, composeGraph, emptyGraph, hasEdges, stateSequence, validateSequence } from '../shared/graph.ts';
import { graphToPython } from '../shared/codegen.ts';
import { BeamNode, Candidate, ConstraintGraph, FieldRanges, Row, Segment } from '../shared/types.ts';
import { CandidateView, SegmentedText, StatePath } from './views/SegmentedText.tsx';
import { GraphView } from './views/GraphView.tsx';
import { BeamTree } from './views/BeamTree.tsx';

interface GraphVersion { graph: ConstraintGraph; note: string; process: number }
interface ForecastRound { graph: ConstraintGraph; graphVersion: number; inputs: Row[]; results: Candidate[] }

function useAsync() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label); setError(null);
    try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  return { busy, error, run };
}

function RecordView({ row }: { row: Row }) {
  return (
    <table className="record"><tbody>
      {Object.entries(row).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v || <i className="muted">—</i>}</td></tr>)}
    </tbody></table>
  );
}

export default function App() {
  const { busy, error, run } = useAsync();
  // dataset_1
  const [data, setData] = useState<DatasetResponse | null>(null);
  // input_1
  const [inputIndex, setInputIndex] = useState<number | null>(null);
  const input = data && inputIndex !== null ? data.rows[inputIndex] : null;
  // generated_text_1 + generated_states_1
  const [generated, setGenerated] = useState<Candidate[]>([]);
  // manual_text_1, inferred_states_1, selected_example_1
  const [manualText, setManualText] = useState('');
  const [inferred, setInferred] = useState<Segment[] | null>(null);
  const [selectedExample, setSelectedExample] = useState<string>('manual');
  // constraint_graph versions (1: from example, 2: + alternative, 3: human-modified). History is kept for revert.
  const [versions, setVersions] = useState<GraphVersion[]>([]);
  const graph = versions.length ? versions[versions.length - 1].graph : null;
  // beam_path_1, alternative_text_1 + alternative_states_1, selected_alternative_1
  const [beamSel, setBeamSel] = useState<BeamNode | null>(null);
  const [alternatives, setAlternatives] = useState<Candidate[]>([]);
  const [selectedAlt, setSelectedAlt] = useState<number | null>(null);
  // forecast rounds (process 5 loop keeps earlier rounds)
  const [rounds, setRounds] = useState<ForecastRound[]>([]);
  const [roundView, setRoundView] = useState(0);
  const [forecastN, setForecastN] = useState(6);
  // field_ranges_1, range results
  const [ranges, setRanges] = useState<FieldRanges>({});
  const [rangeResult, setRangeResult] = useState<{ inputs: Row[]; total: number; results: Candidate[] } | null>(null);
  const [tab, setTab] = useState<'forecast' | 'ranges' | 'code'>('forecast');

  useEffect(() => { api.dataset().then(setData).catch((e) => console.error(e)); }, []);
  const vocab = data?.vocab ?? [];

  const pushGraph = (g: ConstraintGraph, note: string, process: number) => setVersions((v) => [...v, { graph: g, note, process }]);

  // beam_tree_1 = [tool extract] over generated candidates
  const beamTree = useMemo(() => (generated.length ? buildBeamTree(generated) : null), [generated]);

  // ---- Process 1 ----
  const selectInput = (i: number) => {
    setInputIndex(i); setGenerated([]); setInferred(null); setManualText(''); setBeamSel(null); setAlternatives([]); setSelectedAlt(null);
  };
  const generate = () => input && run('model_1 is generating candidates…', async () => {
    const { candidates } = await api.generate(input, { k: 4 });
    setGenerated(candidates); setBeamSel(null); setAlternatives([]); setSelectedAlt(null);
  });

  // ---- Process 2 ----
  const assign = () => input && run('model_2 is assigning states…', async () => {
    const { segments } = await api.assign(input, manualText);
    setInferred(segments); setSelectedExample('manual');
  });
  const exampleStates = (): string[] | null => {
    if (selectedExample === 'manual') return inferred ? stateSequence(inferred) : null;
    const c = generated[Number(selectedExample.slice(4))];
    return c ? stateSequence(c.segments) : null;
  };
  const composeFromExample = () => {
    const states = exampleStates();
    if (!states) return;
    pushGraph(composeGraph(graph ?? emptyGraph(), states), `example: ${states.join(' → ')}`, 2);
  };

  // ---- Process 3 ----
  const generateAlternatives = () => input && beamSel && run('model_1 is generating alternatives…', async () => {
    const { candidates } = await api.generate(input, { k: 4, prefix: beamSel.path });
    setAlternatives(candidates); setSelectedAlt(null);
  });
  const composeAlternative = () => {
    if (selectedAlt === null || !graph) return;
    const states = stateSequence(alternatives[selectedAlt].segments);
    pushGraph(composeGraph(graph, states), `alternative: ${states.join(' → ')}`, 3);
  };

  // ---- Process 5 ----
  const forecast = () => graph && run('Sampling inputs and generating forecasts…', async () => {
    const r = await api.forecast(graph, forecastN, rounds.length + 1);
    setRounds((rs) => { setRoundView(rs.length); return [...rs, { graph, graphVersion: versions.length, ...r }]; });
  });

  // ---- Process 6 ----
  const runRanges = () => graph && run('Expanding field ranges and generating…', async () => {
    setRangeResult(await api.ranges(graph, ranges));
  });
  const distinctValues = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const c of data?.columns ?? []) out[c] = [...new Set(data!.rows.map((r) => r[c]))].sort();
    return out;
  }, [data]);

  // ---- Process 7 ----
  const code = graph ? graphToPython(graph) : '';

  const onCsv = (f: File | undefined) => f && run('Loading dataset…', async () => {
    const d = await api.uploadCsv(await f.text());
    setData(d); setInputIndex(null); setGenerated([]); setVersions([]); setRounds([]); setRangeResult(null); setRanges({});
  });

  const roundShown = rounds[roundView];

  return (
    <div className="app">
      <header>
        <h1>System X <small>controllable data-to-text with state constraints</small></h1>
        {busy && <span className="busy"><span className="spinner" /> {busy}</span>}
        {error && <span className="error" onClick={() => {}}>Error: {error}</span>}
      </header>

      <main>
        {/* ---------------- Dataset (process 1: human select) ---------------- */}
        <section className="col dataset">
          <h2>Dataset <span className="tag">dataset</span></h2>
          <div className="row">
            <label className="filebtn">Upload CSV<input type="file" accept=".csv,text/csv" onChange={(e) => onCsv(e.target.files?.[0])} /></label>
            <button onClick={() => run('Loading…', async () => { setData(await api.resetDataset()); setInputIndex(null); setGenerated([]); setVersions([]); })}>Sample data</button>
          </div>
          <p className="hint">Click a row to make it the input.</p>
          <div className="tablewrap">
            <table className="data">
              <thead><tr>{data?.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {data?.rows.map((r, i) => (
                  <tr key={i} className={i === inputIndex ? 'sel' : ''} onClick={() => selectInput(i)}>
                    {data.columns.map((c) => <td key={c}>{r[c]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ---------------- Input, generation, example, beam tree ---------------- */}
        <section className="col work">
          {!input && <p className="empty">Select an input row from the dataset to begin.</p>}
          {input && (
            <>
              <div className="card">
                <h2>Input <span className="tag">input</span></h2>
                <RecordView row={input} />
              </div>

              <div className="card">
                <h2>1 · Generated text <span className="tag">model_1 generate</span></h2>
                <button className="primary" disabled={!!busy} onClick={generate}>{generated.length ? 'Regenerate' : 'Generate'}</button>
                {generated.map((c, i) => <CandidateView key={i} c={c} vocab={vocab} />)}
              </div>

              <div className="card">
                <h2>2 · Example template <span className="tag">human specify · model_2 assign · human select · tool compose</span></h2>
                <textarea rows={3} placeholder="Write your own description of this input…" value={manualText} onChange={(e) => { setManualText(e.target.value); setInferred(null); }} />
                <button disabled={!!busy || !manualText.trim()} onClick={assign}>Assign states</button>
                <div className="examples">
                  <p className="hint">Choose the example whose state sequence seeds the constraint graph:</p>
                  {inferred && (
                    <label className="choice">
                      <input type="radio" checked={selectedExample === 'manual'} onChange={() => setSelectedExample('manual')} />
                      <div><b>Your text</b><br /><SegmentedText segments={inferred} vocab={vocab} /><br /><StatePath states={stateSequence(inferred)} vocab={vocab} /></div>
                    </label>
                  )}
                  {generated.map((c, i) => (
                    <label className="choice" key={i}>
                      <input type="radio" checked={selectedExample === `gen:${i}`} onChange={() => setSelectedExample(`gen:${i}`)} />
                      <div><b>Generated #{i + 1}</b> <StatePath states={stateSequence(c.segments)} vocab={vocab} /></div>
                    </label>
                  ))}
                </div>
                <button className="primary" disabled={!exampleStates()} onClick={composeFromExample}>{graph ? 'Add example path to graph' : 'Create constraint graph from example'}</button>
              </div>

              <div className="card">
                <h2>3 · Explore alternatives <span className="tag">tool extract · human select · model_1 generate · human select · tool compose</span></h2>
                {!hasEdges(graph) && <p className="hint">Create a constraint graph from an example first (step 2).</p>}
                {hasEdges(graph) && !beamTree && <p className="hint">Generate text in step 1 to build the beam tree.</p>}
                {hasEdges(graph) && beamTree && (
                  <>
                    <p className="hint">Beam tree of the generated candidates' state sequences (edge width = number of candidates). Click a node to choose a path prefix.</p>
                    <div className="scrollx"><BeamTree root={beamTree} vocab={vocab} selectedId={beamSel?.id ?? null} onSelect={(n) => { setBeamSel(n); setAlternatives([]); setSelectedAlt(null); }} /></div>
                    {beamSel && (
                      <div className="row">
                        <span>Prefix: {beamSel.path.length ? <StatePath states={beamSel.path} vocab={vocab} /> : <i>(start)</i>}</span>
                        <button className="primary" disabled={!!busy} onClick={generateAlternatives}>Generate alternatives from here</button>
                      </div>
                    )}
                    {alternatives.map((c, i) => {
                      const novel = validateSequence(stateSequence(c.segments), vocab, graph).length > 0;
                      return (
                        <label className="choice" key={i}>
                          <input type="radio" checked={selectedAlt === i} onChange={() => setSelectedAlt(i)} />
                          <div>
                            <CandidateView c={c} vocab={vocab} />
                            <span className={novel ? 'newpath' : 'muted'}>{novel ? 'new path — not yet allowed by the graph' : 'already allowed by the graph'}</span>
                          </div>
                        </label>
                      );
                    })}
                    {alternatives.length > 0 && <button className="primary" disabled={selectedAlt === null} onClick={composeAlternative}>Add selected alternative to graph</button>}
                  </>
                )}
              </div>
            </>
          )}
        </section>

        {/* ---------------- Constraint graph (process 4) + processes 5–7 ---------------- */}
        <section className="col graphcol">
          <div className="card">
            <h2>4 · Constraint graph <span className="tag">human modify</span></h2>
            {!graph && <p className="empty">No constraint graph yet — create one from an example (step 2).</p>}
            {graph && (
              <>
                <div className="scrollx"><GraphView graph={graph} vocab={vocab} onChange={(g, how) => pushGraph(g, how, 4)} /></div>
                <details>
                  <summary>Versions ({versions.length})</summary>
                  <ol className="versions">
                    {versions.map((v, i) => (
                      <li key={i} className={i === versions.length - 1 ? 'current' : ''}>
                        <span className="tag">p{v.process}</span> {v.note}
                        {i < versions.length - 1 && <button className="link" onClick={() => pushGraph(v.graph, `revert to v${i + 1}`, 4)}>revert</button>}
                      </li>
                    ))}
                  </ol>
                </details>
              </>
            )}
          </div>

          {graph && (
            <div className="card">
              <div className="tabs">
                <button className={tab === 'forecast' ? 'on' : ''} onClick={() => setTab('forecast')}>5 · Forecast</button>
                <button className={tab === 'ranges' ? 'on' : ''} onClick={() => setTab('ranges')}>6 · Field ranges</button>
                <button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>7 · Export code</button>
              </div>

              {tab === 'forecast' && (
                <div>
                  <p className="hint">Sample inputs from the dataset and generate constrained text with the current graph. Edit the graph above and re-run to compare rounds.</p>
                  <div className="row">
                    <label>Samples <input type="number" min={1} max={12} value={forecastN} onChange={(e) => setForecastN(Number(e.target.value))} /></label>
                    <button className="primary" disabled={!!busy} onClick={forecast}>{rounds.length ? 'Re-forecast with current graph' : 'Forecast'}</button>
                    {rounds.length > 1 && (
                      <select value={roundView} onChange={(e) => setRoundView(Number(e.target.value))}>
                        {rounds.map((r, i) => <option key={i} value={i}>Round {i + 1} (graph v{r.graphVersion})</option>)}
                      </select>
                    )}
                  </div>
                  {roundShown && (
                    <>
                      <p className="summary">{roundShown.results.filter((r) => r.valid).length}/{roundShown.results.length} outputs follow the constraints.</p>
                      {roundShown.inputs.map((r, i) => (
                        <div className="forecast" key={i}>
                          <div className="inputline">{Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(' · ')}</div>
                          <CandidateView c={roundShown.results[i]} vocab={vocab} />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {tab === 'ranges' && (
                <div>
                  <p className="hint">Choose values per field; every combination (up to 12) is generated with the current graph.</p>
                  <div className="ranges">
                    {data?.columns.map((c) => (
                      <div key={c} className="rangefield">
                        <b>{c}</b>
                        <div className="vals">
                          {distinctValues[c].map((v) => {
                            const on = (ranges[c] ?? []).includes(v);
                            return (
                              <button key={v} className={on ? 'val on' : 'val'} onClick={() => setRanges((rg) => ({ ...rg, [c]: on ? rg[c].filter((x) => x !== v) : [...(rg[c] ?? []), v] }))}>
                                {v || '(empty)'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button className="primary" disabled={!!busy || !Object.values(ranges).some((v) => v.length)} onClick={runRanges}>Generate for all combinations</button>
                  {rangeResult && (
                    <>
                      <p className="summary">{rangeResult.inputs.length} of {rangeResult.total} combinations · {rangeResult.results.filter((r) => r.valid).length} follow the constraints.</p>
                      {rangeResult.inputs.map((r, i) => (
                        <div className="forecast" key={i}>
                          <div className="inputline">{Object.entries(r).map(([k, v]) => `${k}=${v}`).join(' · ')}</div>
                          <CandidateView c={rangeResult.results[i]} vocab={vocab} />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {tab === 'code' && (
                <div>
                  <div className="row">
                    <button onClick={() => navigator.clipboard.writeText(code)}>Copy</button>
                    <a href={`data:text/x-python;charset=utf-8,${encodeURIComponent(code)}`} download="controlled_generation.py">Download .py</a>
                  </div>
                  <pre className="code">{code}</pre>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
