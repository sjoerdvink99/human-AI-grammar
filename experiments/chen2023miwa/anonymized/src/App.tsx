import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChartCode, DataSourceChoice, Dataset, EncodingHint, EncodingRow, EncodingTable as Enc, ExecutionRecord, Explanation,
  FidelityReport, MarkRow, Region, StageName, SvgDoc,
} from './types';
import { STAGES } from './types';
import { parseCsv } from './tools/csv';
import { extract } from './tools/extract';
import { codeToText, generateCode } from './tools/generate';
import { explainCode } from './tools/translate';
import { matchSentence } from './tools/match';
import { executeForMarks, executeToSvg, executeUntil } from './tools/execute';
import { evaluateFidelity } from './tools/evaluate';
import { diffLines } from './tools/diff';
import { SourceChart, SvgView, type SourceChartHandle } from './components/SourceChart';
import { DatasetTable, HintEditor, MarkTable } from './components/Tables';
import { EncodingTable } from './components/EncodingTable';
import { CodeView, DiffView, ExplanationView } from './components/CodeViews';

interface Sample { id: string; title: string; hints: EncodingHint[] }

/** One accepted version of r4 / r6 / r7 (a round of process 4, or the initial extraction). */
interface Round { encodings: Enc; code: ChartCode; explanation: Explanation; label: string }

export default function App() {
  // ---- inputs: r1, r2, r3* ----------------------------------------------------
  const [samples, setSamples] = useState<Sample[]>([]);
  const [sampleId, setSampleId] = useState<string>('');
  const [sourceChart, setSourceChart] = useState<SvgDoc>(''); // r1
  const [dataset, setDataset] = useState<Dataset | null>(null); // r2
  const [hints, setHints] = useState<EncodingHint[]>([]); // r3*
  const [loadError, setLoadError] = useState<string | null>(null);

  // ---- P1 outputs: r4, r5, r6, r7 (current round) -----------------------------
  const [marks, setMarks] = useState<MarkRow[]>([]); // r5
  const [warnings, setWarnings] = useState<string[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [current, setCurrent] = useState<number>(-1);
  const round = current >= 0 ? rounds[current] : null;
  const encodings = round?.encodings ?? null; // r4
  const code = round?.code ?? null; // r6
  const explanation = round?.explanation ?? null; // r7

  // ---- P2: r8 selection, r9 regions ------------------------------------------
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null); // r8
  const [regions, setRegions] = useState<Region[]>([]); // r9
  const chartRef = useRef<SourceChartHandle>(null);

  // ---- P3: r12, r13 -----------------------------------------------------------
  const [stageChoice, setStageChoice] = useState<StageName | null>(null); // r12
  const [record, setRecord] = useState<ExecutionRecord | null>(null); // r13

  // ---- P4: r4_2 draft, proposal (r6_2, r7_2) -----------------------------------
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Enc | null>(null); // r4_2
  const [proposal, setProposal] = useState<Round | null>(null);
  const [proposalError, setProposalError] = useState<string | null>(null);

  // ---- P5 / P6: r14, r5_2, r15 ------------------------------------------------
  const [dataSource, setDataSource] = useState<DataSourceChoice>('dataset'); // r14
  const [reproduced, setReproduced] = useState<{ marks: MarkRow[]; rows: Record<string, string>[]; source: DataSourceChoice } | null>(null); // r5_2
  const [report, setReport] = useState<FidelityReport | null>(null); // r15
  const [runError, setRunError] = useState<string | null>(null);

  const [tab, setTab] = useState<'explain' | 'execute'>('explain');
  const [extractError, setExtractError] = useState<string | null>(null);

  const resetDownstream = useCallback(() => {
    setSelectedSentence(null); setRegions([]);
    setStageChoice(null); setRecord(null);
    setReproduced(null); setReport(null); setRunError(null);
  }, []);

  const resetAll = useCallback(() => {
    setMarks([]); setWarnings([]); setRounds([]); setCurrent(-1);
    setEditing(false); setDraft(null); setProposal(null); setProposalError(null); setExtractError(null);
    resetDownstream();
  }, [resetDownstream]);

  // ---- loading samples / uploads ---------------------------------------------
  useEffect(() => {
    fetch('/samples/index.json').then((r) => r.json()).then((s: Sample[]) => { setSamples(s); if (s[0]) setSampleId(s[0].id); })
      .catch(() => setLoadError('Could not load the bundled samples.'));
  }, []);

  useEffect(() => {
    const s = samples.find((x) => x.id === sampleId);
    if (!s) return;
    Promise.all([fetch(`/samples/${s.id}.svg`).then((r) => r.text()), fetch(`/samples/${s.id}.csv`).then((r) => r.text())])
      .then(([svg, csv]) => { setSourceChart(svg); setDataset(parseCsv(csv)); setHints(s.hints); resetAll(); setLoadError(null); })
      .catch(() => setLoadError(`Could not load sample ${s.id}.`));
  }, [sampleId, samples, resetAll]);

  const onUpload = async (file: File | undefined, kind: 'svg' | 'csv') => {
    if (!file) return;
    const text = await file.text();
    setSampleId('');
    if (kind === 'svg') setSourceChart(text);
    else { const d = parseCsv(text); setDataset(d); setHints((h) => h.filter((x) => d.columns.includes(x.field))); }
    resetAll();
  };

  // ---- P1: tool_1 extract -> tool_2 generate -> tool_3 translate -----------------
  const deconstruct = () => {
    if (!dataset || !sourceChart) return;
    resetAll();
    try {
      const res = extract(sourceChart, dataset, hints.filter((h) => h.field)); // tool_1 extract -> r4, r5
      const c = generateCode(res.encodings); // tool_2 generate -> r6
      const ex = explainCode(c); // tool_3 translate -> r7
      setMarks(res.marks);
      setWarnings(res.warnings);
      setRounds([{ encodings: res.encodings, code: c, explanation: ex, label: 'extracted' }]);
      setCurrent(0);
    } catch (e) {
      setExtractError((e as Error).message);
    }
  };

  // ---- P2: human select r8 -> tool_1 match r9 -> tool_1 translate r10 ------------
  const selectSentence = (id: string | null) => {
    setSelectedSentence(id);
    const s = explanation?.sentences.find((x) => x.id === id);
    if (!s || !encodings) { setRegions([]); return; }
    const measure = (axis: 'x' | 'y') => chartRef.current?.measureAxis(axis) ?? null;
    setRegions(matchSentence(s, marks, encodings, measure));
  };
  const selected = explanation?.sentences.find((s) => s.id === selectedSentence) ?? null;
  const highlightedRows = useMemo(() => {
    if (!selected || selected.target.kind !== 'value') return undefined;
    const t = selected.target;
    return new Set(marks.filter((m) => m.datum[t.field] === t.value).map((m) => m.id));
  }, [selected, marks]);

  // ---- r11: output preview of r6 -------------------------------------------------
  const output = useMemo(() => {
    if (!code || !dataset) return null;
    try { return { svg: executeToSvg(code, dataset.rows), error: null }; } catch (e) { return { svg: '', error: (e as Error).message }; }
  }, [code, dataset]);

  // ---- P3: human specify r12 -> tool_4 execute r13 -> tool_4 modify (sandbox reset) --
  const runStage = (stage: StageName) => {
    if (!code || !dataset) return;
    setStageChoice(stage);
    setRecord(executeUntil(code, dataset.rows, stage)); // sandbox is disposed inside (tool_4 modify)
  };

  // ---- P4: human modify r4 -> r4_2 -> tool_2 generate r6_2 -> tool_3 translate r7_2 -> human evaluate --
  const startEditing = () => { if (encodings) { setDraft(structuredClone(encodings)); setEditing(true); setProposal(null); } };
  const regenerate = () => {
    if (!draft) return;
    try {
      const c = generateCode(draft);
      const ex = explainCode(c);
      setProposal({ encodings: structuredClone(draft), code: c, explanation: ex, label: `round ${rounds.length}` });
      setProposalError(null);
    } catch (e) { setProposalError((e as Error).message); }
  };
  const proposalPreview = useMemo(() => {
    if (!proposal || !dataset) return null;
    try { return { svg: executeToSvg(proposal.code, dataset.rows), error: null }; } catch (e) { return { svg: '', error: (e as Error).message }; }
  }, [proposal, dataset]);
  const accept = () => {
    if (!proposal) return;
    const next = [...rounds.slice(0, current + 1), proposal];
    setRounds(next); setCurrent(next.length - 1);
    setProposal(null); setEditing(false); setDraft(null);
    resetDownstream();
  };
  const revert = () => { setProposal(null); setEditing(false); setDraft(null); };
  const changed = (row: EncodingRow, key: keyof EncodingRow) => {
    const base = encodings?.rows.find((r) => r.channel === row.channel);
    return !!base && JSON.stringify(base[key]) !== JSON.stringify(row[key]);
  };

  // ---- P5: human specify r14 -> tool_4 execute r5_2; P6: tool_5 evaluate r15 -----------
  const runAndCheck = () => {
    if (!code || !dataset) return;
    try {
      const out = executeForMarks(code, dataSource, dataset.rows, marks); // tool_4 execute -> r5_2
      setReproduced({ marks: out.marks, rows: out.rows, source: dataSource });
      setRunError(null);
      // P6 starts as soon as r5_2 exists: tool_5 evaluate (r6, r1, r5_2) -> r15
      const label = (i: number) => {
        const d = marks[i]?.datum;
        return d ? `${marks[i].tag === 'rect' ? 'bar' : marks[i].tag === 'circle' ? 'dot' : 'vertex'} ${i + 1} (${Object.values(d)[0]})` : `#${i + 1}`;
      };
      setReport(evaluateFidelity(sourceChart, out.marks, label));
    } catch (e) {
      setRunError((e as Error).message); setReproduced(null); setReport(null);
    }
  };

  // ---------------------------------------------------------------------------------
  return (
    <div className="app">
      <header>
        <h1>Chart Deconstruction Workbench</h1>
        <div className="loaders">
          <label>Sample&nbsp;
            <select value={sampleId} onChange={(e) => setSampleId(e.target.value)}>
              <option value="" disabled>— uploaded files —</option>
              {samples.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          <label className="file">Upload chart (.svg)<input type="file" accept=".svg,image/svg+xml" onChange={(e) => onUpload(e.target.files?.[0], 'svg')} /></label>
          <label className="file">Upload data (.csv)<input type="file" accept=".csv,text/csv" onChange={(e) => onUpload(e.target.files?.[0], 'csv')} /></label>
        </div>
      </header>
      {loadError && <div className="error banner">{loadError}</div>}

      <main>
        {/* ---------------- column 1: r1 / r10 and r2 ---------------- */}
        <section className="col">
          <div className="panel">
            <h2>Source chart <span className="tag">r1{regions.length ? ' → r10' : ''}</span></h2>
            {sourceChart ? (
              <SourceChart ref={chartRef} svg={sourceChart} regions={regions}
                caption={selected ? `Showing: ${selected.text}` : explanation ? 'Click a sentence in the explanation to see where it applies.' : undefined} />
            ) : <p className="muted">Load a sample or upload an SVG chart.</p>}
            {selected && regions.length === 0 && <p className="muted">This sentence has no visible counterpart in the chart.</p>}
          </div>
          <div className="panel">
            <h2>Dataset <span className="tag">r2</span></h2>
            {dataset ? <DatasetTable dataset={dataset} highlight={highlightedRows} /> : <p className="muted">Load a sample or upload a CSV file.</p>}
          </div>
        </section>

        {/* ---------------- column 2: r3*, r4, r5 ---------------- */}
        <section className="col">
          <div className="panel">
            <h2>1 · Channel hints <span className="tag">r3*</span></h2>
            <p className="muted">Tell the workbench which data field drives which visual channel of the chart.</p>
            {dataset && <HintEditor hints={hints} columns={dataset.columns} onChange={setHints} />}
            <button className="primary" disabled={!dataset || !sourceChart || !hints.some((h) => h.field)} onClick={deconstruct}>
              Deconstruct chart
            </button>
            {extractError && <div className="error">{extractError}</div>}
            {warnings.map((w, i) => <div key={i} className="warning">{w}</div>)}
          </div>

          {encodings && (
            <div className="panel">
              <h2>Encodings <span className="tag">{editing ? 'r4 → r4_2 (editing)' : 'r4'}</span>
                <span className="spacer" />
                {!editing && <button className="ghost" onClick={startEditing}>Edit encodings</button>}
              </h2>
              <EncodingTable
                table={editing && draft ? draft : encodings}
                columns={dataset?.columns ?? []}
                editable={editing}
                changed={editing ? changed : undefined}
                onChange={(t) => { setDraft(t); setProposal(null); }}
              />
              {editing && (
                <div className="row-actions">
                  <button className="primary" onClick={regenerate}>Regenerate code &amp; explanation</button>
                  <button className="ghost" onClick={revert}>Cancel</button>
                </div>
              )}
              {proposalError && <div className="error">{proposalError}</div>}
              {rounds.length > 1 && (
                <div className="history">
                  <span className="muted">Versions:</span>
                  {rounds.map((r, i) => (
                    <button key={i} className={`chip ${i === current ? 'on' : ''}`} onClick={() => { setCurrent(i); resetDownstream(); setEditing(false); setProposal(null); }}>
                      {r.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {proposal && code && explanation && (
            <div className="panel proposal">
              <h2>Review the change <span className="tag">r6_2 · r7_2</span></h2>
              <div className="compare">
                <div>
                  <div className="sub">Current output</div>
                  {output?.svg && <SvgView svg={output.svg} />}
                </div>
                <div>
                  <div className="sub">Proposed output</div>
                  {proposalPreview?.svg ? <SvgView svg={proposalPreview.svg} /> : <div className="error">{proposalPreview?.error}</div>}
                  {proposalPreview?.svg.includes('NaN') && <div className="warning">Some marks get no valid position: a domain probably does not contain the field’s values.</div>}
                </div>
              </div>
              <div className="sub">Code changes</div>
              <DiffView lines={diffLines(codeToText(code), codeToText(proposal.code))} />
              <div className="sub">New explanation</div>
              <ExplanationView explanation={proposal.explanation} selectedId={null} />
              <div className="row-actions">
                <button className="primary" onClick={accept}>Accept change</button>
                <button className="ghost" onClick={revert}>Revert</button>
                <button className="ghost" onClick={() => setProposal(null)}>Keep editing</button>
              </div>
            </div>
          )}

          {marks.length > 0 && (
            <div className="panel">
              <h2>Marks found in the chart <span className="tag">r5</span></h2>
              <MarkTable marks={marks} />
            </div>
          )}
        </section>

        {/* ---------------- column 3: r6, r7, r11, runners ---------------- */}
        <section className="col">
          {code && explanation ? (
            <>
              <div className="tabs">
                <button className={tab === 'explain' ? 'on' : ''} onClick={() => setTab('explain')}>Explanation &amp; code</button>
                <button className={tab === 'execute' ? 'on' : ''} onClick={() => setTab('execute')}>Run &amp; check</button>
              </div>
              {tab === 'explain' ? (
                <>
                  <div className="panel">
                    <h2>Explanation <span className="tag">r7</span></h2>
                    <ExplanationView explanation={explanation} selectedId={selectedSentence} onSelect={selectSentence} />
                  </div>
                  <div className="panel">
                    <h2>Generated code <span className="tag">r6</span></h2>
                    <CodeView code={code} activeStage={selected?.stage ?? null} />
                  </div>
                </>
              ) : (
                <>
                  <div className="panel">
                    <h2>Step through the code <span className="tag">r11 · r12 → r13</span></h2>
                    <div className="output">
                      {output?.svg ? <SvgView svg={output.svg} /> : <div className="error">{output?.error}</div>}
                    </div>
                    <div className="stages">
                      <span className="muted">Run up to stage:</span>
                      {STAGES.map((s) => (
                        <button key={s} className={`chip ${stageChoice === s ? 'on' : ''}`} onClick={() => runStage(s)}>{s}</button>
                      ))}
                    </div>
                    {record && (
                      <div className="record">
                        {record.ok ? (
                          <table>
                            <thead><tr><th>variable</th><th>kind</th><th>value after “{record.stage}”</th></tr></thead>
                            <tbody>{record.fields.map((f) => <tr key={f.name}><td><code>{f.name}</code></td><td>{f.kind}</td><td className="mono">{f.value}</td></tr>)}</tbody>
                          </table>
                        ) : <div className="error">{record.error}</div>}
                        <button className="ghost" onClick={() => { setRecord(null); setStageChoice(null); }}>Clear</button>
                      </div>
                    )}
                    <CodeView code={code} activeStage={stageChoice} />
                  </div>
                  <div className="panel">
                    <h2>Reproduce &amp; check fidelity <span className="tag">r14 → r5_2 → r15</span></h2>
                    <div className="segmented">
                      <button className={dataSource === 'dataset' ? 'on' : ''} onClick={() => setDataSource('dataset')}>Use the dataset</button>
                      <button className={dataSource === 'recovered' ? 'on' : ''} onClick={() => setDataSource('recovered')}>Use values recovered from the chart</button>
                    </div>
                    <button className="primary" onClick={runAndCheck}>Run program</button>
                    {runError && <div className="error">{runError}</div>}
                    {report && (
                      <div className={`report ${report.verdict}`}>
                        <b>{report.verdict === 'match' ? '✓ Faithful' : report.verdict === 'partial' ? '◐ Partly faithful' : '✗ Not faithful'}</b>
                        <p>{report.summary}</p>
                        {report.details.length > 0 && <ul>{report.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
                      </div>
                    )}
                    {reproduced && (
                      <>
                        <div className="sub">Reproduced marks <span className="tag">r5_2</span> — input: {reproduced.source === 'dataset' ? 'dataset' : 'values recovered from the chart'}</div>
                        <MarkTable marks={reproduced.marks} rows={reproduced.rows} />
                      </>
                    )}
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="panel empty">
              <h2>Program</h2>
              <p className="muted">Add channel hints and press <b>Deconstruct chart</b> to generate code that reproduces the chart, with a plain-language explanation.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
