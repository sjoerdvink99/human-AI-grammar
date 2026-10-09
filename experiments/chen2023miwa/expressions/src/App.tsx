import { useEffect, useMemo, useRef, useState } from 'react';
import type { Action, Alert, DataTable, Entity, InputData, MatchedElements, ProgramVersion, RunRequest, TraceRow } from './types';
import { PageFrame, type PageFrameHandle, type PageMode } from './components/PageFrame';
import { DataTableView, InputDataTable } from './components/Tables';
import { ExplanationView, ScriptView, TraceTable } from './components/ProgramViews';
import { DebugPanel } from './components/DebugPanel';
import { extract } from './tools/extract';
import { synthesizeScript } from './tools/synthesize';
import { explainScript } from './tools/explain';
import { matchEntity, highlightMatches, clearHighlight, HIGHLIGHT } from './tools/match';
import { runToCompletion } from './tools/execute';
import { evaluateRun } from './tools/evaluate';

type Tab = 'demonstrate' | 'program' | 'debug' | 'run';

interface Persisted {
  inputData: InputData;
  actions: Action[];
  versions: ProgramVersion[];
  current: number;
  url: string;
}

const STORE = 'systemx-state-v1';
const DEFAULT_INPUT: InputData = { columns: ['query'], rows: [['space'], ['garden'], ['history']] };

function load(): Partial<Persisted> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}

const EMPTY_TABLE: DataTable = { columns: [], rows: [] };

/** tool_2 generate then tool_3 translate, producing a new program version. */
function buildVersion(trace: TraceRow[], version: number): ProgramVersion {
  const script = synthesizeScript(trace);
  return { version, trace, script, explanation: explainScript(script) };
}

export default function App() {
  const saved = useMemo(load, []);
  const page = useRef<PageFrameHandle>(null);
  const [startUrl, setStartUrl] = useState<string | null>(saved.url ?? null);
  const [url, setUrl] = useState(saved.url ?? '');
  const [tab, setTab] = useState<Tab>('demonstrate');
  const [mode, setMode] = useState<PageMode>('browse');
  const [busy, setBusy] = useState(false);

  // representations
  const [inputData, setInputData] = useState<InputData>(saved.inputData ?? DEFAULT_INPUT);
  const [actions, setActions] = useState<Action[]>(saved.actions ?? []);
  const [versions, setVersions] = useState<ProgramVersion[]>(saved.versions ?? []);
  const [current, setCurrent] = useState(saved.current ?? -1);
  const [draftTrace, setDraftTrace] = useState<TraceRow[] | null>(null);
  const [candidate, setCandidate] = useState<ProgramVersion | null>(null);
  const [entity, setEntity] = useState<Entity | null>(null);
  const [matched, setMatched] = useState<MatchedElements | null>(null);
  const [scrapedData2, setScrapedData2] = useState<DataTable | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [runStatus, setRunStatus] = useState('');
  const [pendingEnter, setPendingEnter] = useState<{ selector: string; el: HTMLInputElement } | null>(null);

  const program = current >= 0 ? versions[current] : null;

  useEffect(() => {
    if (startUrl) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => setStartUrl(c.sampleUrl))
      .catch(() => setStartUrl('http://localhost:3001/sample/'));
  }, [startUrl]);

  useEffect(() => {
    const p: Persisted = { inputData, actions, versions, current, url };
    localStorage.setItem(STORE, JSON.stringify(p));
  }, [inputData, actions, versions, current, url]);

  // Process 1 — tool_1 extract (recomputed whenever actions change)
  const extracted = useMemo(() => extract(actions), [actions]);

  // keep the editable trace (process 4) in sync with the current version
  useEffect(() => {
    setDraftTrace(program ? program.trace : null);
  }, [program]);

  const record = (a: Action) => setActions((xs) => [...xs, a]);

  const generateProgram = () => {
    if (!extracted.trace.length) return;
    const v = buildVersion(extracted.trace, versions.length + 1);
    setVersions((vs) => [...vs, v]);
    setCurrent(versions.length);
    setCandidate(null);
    setMode('browse');
    setTab('program');
  };

  // Process 2 — [human select] entity -> [tool_1 match] -> [tool_1 translate]
  const selectEntity = (e: Entity) => {
    const doc = page.current?.doc();
    if (!doc) return;
    if (entity?.selector === e.selector) {
      setEntity(null);
      setMatched(null);
      clearHighlight(doc, HIGHLIGHT.match);
      return;
    }
    setEntity(e);
    const m = matchEntity(doc, e);
    setMatched(m);
    highlightMatches(doc, m);
  };

  // Process 4 — regenerate from the modified trace, then human evaluates
  const regenerate = () => {
    if (!draftTrace) return;
    setCandidate(buildVersion(draftTrace, versions.length + 1));
  };
  const acceptCandidate = () => {
    if (!candidate) return;
    setVersions((vs) => [...vs, candidate]);
    setCurrent(versions.length);
    setCandidate(null);
  };
  const discardCandidate = () => {
    setCandidate(null);
    setDraftTrace(program?.trace ?? null);
  };
  const traceEdited = !!program && !!draftTrace && JSON.stringify(draftTrace) !== JSON.stringify(program.trace);

  // Process 5 — run_request -> tool_4 execute -> scraped_data_2; Process 6 — tool_5 evaluate
  const stopRun = useRef(false);
  const run = async (req: RunRequest) => {
    if (!program || !page.current) return;
    setBusy(true);
    setScrapedData2(null);
    setAlerts([]);
    stopRun.current = false;
    let n = 0;
    try {
      const { data, errors } = await runToCompletion(program.script, page.current, inputData, req, (r) => {
        n++;
        setRunStatus(`step ${n} · ${r.value ?? ''} · ${r.url}`);
      });
      setScrapedData2(data);
      setRunStatus(`Finished: ${data.rows.length} rows${errors.length ? `, ${errors.length} problem(s) during the run` : ''}.`);
      // Process 6 is triggered automatically by every completed run
      setAlerts(evaluateRun(program.script, page.current.doc(), data));
    } catch (e) {
      setRunStatus(`Run failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const pageMode: PageMode = busy ? 'running' : tab === 'demonstrate' ? mode : 'browse';

  return (
    <div className="app">
      <div className="left">
        {startUrl ? (
          <PageFrame
            ref={page}
            initialUrl={startUrl}
            mode={pageMode}
            onRecord={record}
            onEnterRequest={(selector, el) => setPendingEnter({ selector, el })}
            onUrlChange={(u) => {
              setUrl(u);
              setMatched(null);
              setEntity(null);
            }}
          />
        ) : (
          <p className="muted pad">Loading…</p>
        )}
        {tab === 'demonstrate' && (
          <div className={`mode-banner mode-${pageMode}`}>
            {pageMode === 'browse' && 'Browsing — clicks navigate normally and are not recorded.'}
            {pageMode === 'scrape_text' && 'Recording: click an element to scrape its text.'}
            {pageMode === 'scrape_link' && 'Recording: click a link to scrape its address.'}
            {pageMode === 'click' && 'Recording: click a link or button to record a click.'}
            {pageMode === 'enter' && 'Recording: click a text field to enter a value from the input data.'}
            {pageMode === 'running' && 'Program is running…'}
          </div>
        )}
      </div>

      <div className="right">
        <nav className="tabs">
          {(
            [
              ['demonstrate', '1 · Demonstrate'],
              ['program', '2 · Program'],
              ['debug', '3 · Debug'],
              ['run', '4 · Run'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => !busy && setTab(t)} disabled={busy && tab !== t}>
              {label}
            </button>
          ))}
        </nav>

        <div className="panel">
          {tab === 'demonstrate' && (
            <>
              <section className="card">
                <header className="card-head">
                  <h3>Demonstrate</h3>
                </header>
                <div className="modes">
                  {(
                    [
                      ['browse', 'Browse'],
                      ['scrape_text', 'Scrape text'],
                      ['scrape_link', 'Scrape link'],
                      ['click', 'Click'],
                      ['enter', 'Enter text'],
                    ] as [PageMode, string][]
                  ).map(([m, label]) => (
                    <button key={m} className={`mode-btn ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="hint">
                  Show the task on the page: enter values from the input data, click to navigate, and scrape at least two
                  items of a list so the program can generalize to all of them. Scrape the same items on the next page to
                  teach pagination.
                </p>
                {pendingEnter && (
                  <EnterDialog
                    selector={pendingEnter.selector}
                    inputData={inputData}
                    onCancel={() => setPendingEnter(null)}
                    onConfirm={(value, column) => {
                      pendingEnter.el.value = value;
                      record({
                        id: `a${Date.now().toString(36)}`,
                        kind: 'enter',
                        selector: pendingEnter.selector,
                        pageUrl: page.current?.url() ?? url,
                        value,
                        column,
                      });
                      setPendingEnter(null);
                    }}
                  />
                )}
              </section>

              <InputDataTable data={inputData} onChange={setInputData} />

              <section className="card">
                <header className="card-head">
                  <h3>Recorded actions</h3>
                  <span className="muted">{actions.length}</span>
                  <button className="small" disabled={!actions.length} onClick={() => setActions((a) => a.slice(0, -1))}>
                    Undo last
                  </button>
                  <button
                    className="small"
                    disabled={!actions.length}
                    onClick={() => {
                      setActions([]);
                      clearHighlight(page.current?.doc() ?? null, HIGHLIGHT.picked);
                    }}
                  >
                    Clear
                  </button>
                </header>
                <TraceTable trace={extracted.trace} inputData={inputData} readOnly />
              </section>

              <DataTableView data={extracted.scrapedData} title="Scraped during demonstration" emptyText="Scrape some elements to see data here." />

              <div className="cta">
                <button className="primary" disabled={!extracted.trace.length} onClick={generateProgram}>
                  Generate program from demonstration →
                </button>
              </div>
            </>
          )}

          {tab === 'program' && (
            <>
              {!program ? (
                <p className="muted pad">No program yet. Demonstrate the task first.</p>
              ) : (
                <>
                  <VersionBar versions={versions} current={current} onPick={(i) => { setCurrent(i); setCandidate(null); }} />
                  {candidate ? (
                    <>
                      <div className="compare-banner">
                        <strong>Review the regenerated program.</strong> Keep it, or discard it and go back to version {program.version}.
                        <div>
                          <button className="primary" onClick={acceptCandidate}>
                            Accept as version {candidate.version}
                          </button>
                          <button onClick={discardCandidate}>Discard</button>
                        </div>
                      </div>
                      <div className="compare">
                        <div>
                          <ExplanationView explanation={program.explanation} title={`Current · v${program.version}`} />
                          <ScriptView script={program.script} title="Program" />
                        </div>
                        <div>
                          <ExplanationView explanation={candidate.explanation} title={`Regenerated · v${candidate.version}`} />
                          <ScriptView script={candidate.script} title="Program" />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <ExplanationView explanation={program.explanation} onSelectEntity={selectEntity} activeSelector={entity?.selector} />
                      {entity && matched && (
                        <div className={`match-banner ${matched.count ? '' : 'none'}`}>
                          “{entity.text}” → <strong>{matched.count}</strong> element{matched.count === 1 ? '' : 's'} highlighted on this page
                          {matched.count === 0 && ' (navigate to the page where this step applies)'}
                          <code>{matched.selector}</code>
                        </div>
                      )}
                      <ScriptView script={program.script} />
                      <section className="card">
                        <header className="card-head">
                          <h3>Trace</h3>
                          <span className="muted">edit steps, then regenerate</span>
                          <button className="small" disabled={!traceEdited} onClick={() => setDraftTrace(program.trace)}>
                            Undo edits
                          </button>
                          <button className="small primary" disabled={!traceEdited} onClick={regenerate}>
                            Regenerate program
                          </button>
                        </header>
                        <TraceTable trace={draftTrace ?? []} onChange={setDraftTrace} inputData={inputData} />
                      </section>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'debug' &&
            (program ? (
              <DebugPanel script={program.script} browser={() => page.current!} inputData={inputData} onBusy={setBusy} />
            ) : (
              <p className="muted pad">No program to debug yet.</p>
            ))}

          {tab === 'run' &&
            (program ? (
              <>
                <InputDataTable data={inputData} onChange={setInputData} />
                <section className="card">
                  <header className="card-head">
                    <h3>Run program v{program.version}</h3>
                  </header>
                  <div className="toolbar">
                    <button className="primary" disabled={busy} onClick={() => run('all_rows')}>
                      Run on all input rows
                    </button>
                    <button disabled={busy} onClick={() => run('first_row')}>
                      Run on first row only
                    </button>
                  </div>
                  {runStatus && <p className="status">{runStatus}</p>}
                </section>
                {alerts.length > 0 && (
                  <section className="card">
                    <header className="card-head">
                      <h3>Alerts</h3>
                    </header>
                    <ul className="alerts">
                      {alerts.map((a, i) => (
                        <li key={i} className={`alert ${a.level}`}>
                          {a.message}
                          {a.selector && (
                            <button className="small" onClick={() => selectEntity({ text: a.selector!, selector: a.selector! })}>
                              show on page
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {scrapedData2 && <DataTableView data={scrapedData2} title="Scraped data" emptyText="The run produced no rows." />}
              </>
            ) : (
              <p className="muted pad">No program to run yet.</p>
            ))}
        </div>
      </div>
    </div>
  );
}

function VersionBar({ versions, current, onPick }: { versions: ProgramVersion[]; current: number; onPick: (i: number) => void }) {
  return (
    <div className="version-bar">
      Program version:
      {versions.map((v, i) => (
        <button key={i} className={`small ${i === current ? 'active' : ''}`} onClick={() => onPick(i)}>
          v{v.version}
        </button>
      ))}
    </div>
  );
}

function EnterDialog({
  selector,
  inputData,
  onCancel,
  onConfirm,
}: {
  selector: string;
  inputData: InputData;
  onCancel: () => void;
  onConfirm: (value: string, column?: string) => void;
}) {
  const [column, setColumn] = useState<string>(inputData.columns[0] ?? '');
  const [literal, setLiteral] = useState('');
  const first = inputData.rows[0] ?? [];
  const value = column ? first[inputData.columns.indexOf(column)] ?? '' : literal;
  return (
    <div className="enter-dialog">
      <div>
        Enter into <code>{selector}</code>:
      </div>
      <label>
        <select value={column} onChange={(e) => setColumn(e.target.value)}>
          {inputData.columns.map((c) => (
            <option key={c} value={c}>
              input column “{c}” (row 1: {first[inputData.columns.indexOf(c)] || '—'})
            </option>
          ))}
          <option value="">a fixed value…</option>
        </select>
      </label>
      {!column && <input autoFocus value={literal} onChange={(e) => setLiteral(e.target.value)} placeholder="value to type" />}
      <div>
        <button className="primary small" onClick={() => onConfirm(value, column || undefined)}>
          Record
        </button>
        <button className="small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
