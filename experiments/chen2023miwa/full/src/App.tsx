// System X: create web automation scripts by demonstration.
// Owns the shared state of all six processes of design.json:
//   P1 demonstrate -> tool_1 extract -> tool_2 generate -> tool_3 translate
//   P2 hover entity -> tool_1 match -> tool_1 translate (highlight)
//   P3 Step -> tool_4 execute -> tool_4 modify (debug view)          [loop]
//   P4 modify trace -> tool_2 generate -> tool_3 translate -> human evaluate (Keep / Revert)  [loop]
//   P5 Run all -> tool_4 execute -> scraped_data_2
//   P6 tool_5 evaluate during the run -> alerts
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserPane, type BrowserHandle, type Mode } from './components/BrowserPane.tsx';
import { DebugPanel, type DebugState } from './components/DebugPanel.tsx';
import { ExplanationPanel } from './components/ExplanationPanel.tsx';
import { OutputPanel } from './components/OutputPanel.tsx';
import { ScriptView } from './components/ScriptView.tsx';
import { SourceEditor, TracePanel } from './components/TracePanel.tsx';
import { AnomalyDetector } from './lib/anomaly.ts';
import type { Program } from './lib/dsl.ts';
import { clearHighlight, highlight } from './lib/highlighter.ts';
import { IframeDriver } from './lib/iframeDriver.ts';
import { execute, type StepResult } from './lib/interpreter.ts';
import { demoTable, extract, newTraceId, nextRowFor } from './lib/recorder.ts';
import { matchElements } from './lib/resolve.ts';
import { synthesize, traceToStmt } from './lib/synthesizer.ts';
import { TableBuilder } from './lib/table.ts';
import { explain, type EntityRef, type ExplanationLine } from './lib/translator.ts';
import type { Alert, DataTable, DemoAction, EnterSource, InputData, TraceRow } from './lib/types.ts';
import { evaluateOne } from './lib/xpath.ts';

/** One synthesized version: trace_n, script_n, explanation_n. */
interface Version {
  n: number;
  trace: TraceRow[];
  program: Program;
  explanation: ExplanationLine[];
  cause: 'demonstration' | 'edit' | 'start';
  what: string;
}

interface Session {
  kind: 'debug' | 'run';
  gen: AsyncGenerator<StepResult, void, void>;
  builder: TableBuilder;
  detector: AnomalyDetector;
  cancelled: boolean;
}

const SITES = [
  { label: 'Bookshelf', path: '/sites/books' },
  { label: 'People Finder', path: '/sites/people' },
];
const STORE = 'system-x-session';

function makeVersion(n: number, trace: TraceRow[], cause: Version['cause'], what: string): Version {
  const program = synthesize(trace); // tool_2 generate
  return { n, trace, program, explanation: explain(program) /* tool_3 translate */, cause, what };
}

function lineText(l: ExplanationLine): string {
  return l.segments.map((s) => (typeof s === 'string' ? s : s.entity.label)).join('');
}

export function App() {
  const saved = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(STORE) ?? 'null') as { trace: TraceRow[]; input: InputData | null; site: string } | null; } catch { return null; }
  }, []);
  const browser = useRef<BrowserHandle>(null);
  const [site, setSite] = useState(saved?.site ?? SITES[0]!.path);
  const [nonce, setNonce] = useState(0);
  const [mode, setMode] = useState<Mode>('scrape');
  const [input, setInput] = useState<InputData | null>(saved?.input ?? null);
  const [history, setHistory] = useState<Version[]>(() => [makeVersion(1, saved?.trace ?? [], 'start', 'started')]);
  const [redo, setRedo] = useState<TraceRow[]>([]);
  const [review, setReview] = useState<{ prev: Version; next: Version } | null>(null);
  const [typeReq, setTypeReq] = useState<{ el: Element; url: string; source: EnterSource } | null>(null);
  const [tab, setTab] = useState<'trace' | 'script' | 'debug'>('trace');
  const [debug, setDebug] = useState<DebugState | null>(null);
  const [runData, setRunData] = useState<DataTable | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState('');
  const [activeStmt, setActiveStmt] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [focusIds, setFocusIds] = useState<Set<string>>(new Set());
  const [matchInfo, setMatchInfo] = useState<{ entity: EntityRef; count: number } | null>(null);
  const [showPrev, setShowPrev] = useState(false);
  const session = useRef<Session | null>(null);

  const cur = history.at(-1)!;
  const trace = cur.trace;
  const program = cur.program;
  const demoData = useMemo(() => demoTable(trace, program), [trace, program]); // scraped_data_1
  const stmtMap = useMemo(() => traceToStmt(program), [program]);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ trace, input, site }));
  }, [trace, input, site]);

  const endSession = useCallback(() => {
    if (session.current) session.current.cancelled = true;
    session.current = null;
    clearHighlight(browser.current?.doc(), 'debug');
    setActiveStmt(null);
  }, []);

  /** A new trace version: resynthesize and re-explain. Edits (P4) go to human review. */
  const commit = useCallback(
    (next: TraceRow[], cause: 'demonstration' | 'edit', what: string) => {
      const v = makeVersion(cur.n + 1, next, cause, what);
      setHistory((h) => [...h, v]);
      setReview(cause === 'edit' ? { prev: cur, next: v } : null);
      setRunData(null);
      setAlerts([]);
      setFocusIds(new Set());
      setDebug(null);
      endSession();
    },
    [cur, endSession],
  );

  // ---- process 1: demonstration (human specify -> tool_1 extract) ----
  const onAction = useCallback(
    (a: DemoAction) => {
      const row = extract(a, input);
      const base = trace.length === 0 && a.type !== 'goto' ? [{ id: newTraceId(), type: 'goto' as const, url: a.url }] : [];
      setRedo([]);
      commit([...trace, ...base, row], 'demonstration', `recorded ${a.type}`);
    },
    [trace, input, commit],
  );

  const onTypeRequest = useCallback(
    (el: Element, url: string) => {
      const source: EnterSource = input?.columns.length
        ? { type: 'column', column: input.columns[0]!, row: Math.min(nextRowFor(trace, input.columns[0]!), input.rows.length - 1) }
        : { type: 'literal', text: '' };
      setTypeReq({ el, url, source });
    },
    [input, trace],
  );

  const confirmType = () => {
    if (!typeReq) return;
    const { el, url, source } = typeReq;
    const text = source.type === 'literal' ? source.text : input?.rows[source.row ?? 0]?.[source.column] ?? '';
    (el as HTMLInputElement).value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    onAction({ type: 'enter', url, element: el, source });
    setTypeReq(null);
  };

  // ---- process 4: refine (human modify -> resynthesize -> human evaluate) ----
  const undo = () => {
    const last = trace.at(-1);
    if (!last) return;
    setRedo((r) => [...r, last]);
    commit(trace.slice(0, -1), 'edit', `undid action ${trace.length}`);
  };
  const redoAction = () => {
    const row = redo.at(-1);
    if (!row) return;
    setRedo((r) => r.slice(0, -1));
    commit([...trace, row], 'edit', `redid action ${trace.length + 1}`);
  };
  const keep = () => setReview(null);
  const revert = () => {
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));
    setReview(null);
  };
  const changed = useMemo(() => {
    if (!review) return undefined;
    const before = new Set(review.prev.explanation.map(lineText));
    return new Set(review.next.explanation.filter((l) => !before.has(lineText(l))).map((l) => l.stmtId));
  }, [review]);

  // ---- process 2: hover an entity (tool_1 match -> tool_1 translate) ----
  const onHover = useCallback((entity: EntityRef | null) => {
    const doc = browser.current?.doc();
    if (!entity) {
      clearHighlight(doc, 'entity');
      setMatchInfo(null);
      return;
    }
    if (!doc) return;
    const els = matchElements(doc, entity.sel, entity.scopes); // matched_elements
    highlight(doc, els, 'entity', { scroll: true, label: (i) => (i === 0 ? entity.label : '') }); // highlighted_view
    setMatchInfo({ entity, count: els.length });
  }, []);

  // ---- tool_4 sessions shared by processes 3 and 5 ----
  const startSession = (kind: Session['kind']): Session | null => {
    const iframe = browser.current?.iframe();
    if (!iframe) return null;
    endSession();
    const builder = new TableBuilder();
    const s: Session = {
      kind,
      builder,
      detector: new AnomalyDetector(program),
      gen: execute(program, new IframeDriver(iframe, kind === 'run' ? 60 : 0), input, builder),
      cancelled: false,
    };
    session.current = s;
    return s;
  };

  const showStep = (r: StepResult) => {
    setActiveStmt(r.stmtId);
    const doc = browser.current?.doc();
    const el = r.xpath ? evaluateOne(doc!, r.xpath) : null;
    if (el) highlight(doc, [el], 'debug', { scroll: true, label: () => `${r.stmtId} ${r.op}` });
    else clearHighlight(doc, 'debug');
  };

  // process 3: Step (next_step) -> tool_4 execute -> tool_4 modify (debug_view)
  const step = async () => {
    let s = session.current;
    if (!s || s.kind !== 'debug') {
      s = startSession('debug');
      if (!s) return;
      setAlerts([]);
      setDebug({ results: [], table: { columns: [], rows: [] }, finished: false, busy: true });
    } else setDebug((d) => d && { ...d, busy: true });
    try {
      const { value, done } = await s.gen.next();
      if (s.cancelled) return;
      if (done || !value) {
        setDebug((d) => d && { ...d, busy: false, finished: true });
        return;
      }
      s.detector.observe(value);
      s.detector.checkTable(s.builder.table());
      setAlerts(s.detector.list());
      showStep(value);
      setDebug((d) => ({ results: [...(d?.results ?? []), value], table: s!.builder.table(), finished: false, busy: false }));
    } catch (e) {
      setDebug((d) => d && { ...d, busy: false, finished: true });
      setProgress(String(e));
    }
  };
  const restartDebug = () => { endSession(); setDebug(null); setTimeout(step, 0); };
  const stopDebug = () => { endSession(); setDebug(null); };

  // process 5: Run all (run_request) -> tool_4 execute -> scraped_data_2, with process 6 alongside
  const runAll = async () => {
    setDebug(null);
    const s = startSession('run');
    if (!s) return;
    setRunning(true);
    setAlerts([]);
    setRunData({ columns: [], rows: [] });
    try {
      for await (const r of s.gen) {
        if (s.cancelled) break;
        s.detector.observe(r); // tool_5 evaluate
        showStep(r);
        setProgress(`Step ${r.n}: ${r.stmtId} ${r.op}${r.value ? ` → ${r.value}` : ''}`);
        if (r.op === 'scrape' || r.op === 'next-page' || r.op === 'last-page') {
          s.detector.checkTable(s.builder.table());
          setRunData(s.builder.table());
          setAlerts(s.detector.list());
        }
      }
    } catch (e) {
      setProgress(`Run failed: ${(e as Error).message}`);
    }
    s.detector.checkTable(s.builder.table());
    setRunData(s.builder.table());
    setAlerts(s.detector.list());
    setRunning(false);
    if (session.current === s) endSession();
  };

  const locked = running || !!debug;
  const startUrl = `${window.location.origin}${site}`;

  return (
    <div className="app">
      <header className="top">
        <h1>System X <span>web automation by demonstration</span></h1>
        <nav>
          {SITES.map((s) => (
            <button key={s.path} className={site === s.path ? 'active' : ''} disabled={locked} onClick={() => { setSite(s.path); setNonce((n) => n + 1); }}>
              {s.label}
            </button>
          ))}
        </nav>
        <span className="version">script v{cur.n}</span>
      </header>

      <main className="layout">
        <BrowserPane
          key={nonce}
          ref={browser}
          startUrl={startUrl}
          mode={locked ? 'browse' : mode}
          locked={locked}
          onMode={setMode}
          onAction={onAction}
          onTypeRequest={onTypeRequest}
          onNavigate={() => setMatchInfo(null)}
        />

        <div className="side">
          {review && (
            <div className="review">
              <div>
                <b>Script v{review.next.n}</b> was synthesized after you {review.next.what}. Changed steps are marked.
                <button className="link" onClick={() => setShowPrev((x) => !x)}>{showPrev ? 'Hide' : 'Show'} v{review.prev.n}</button>
              </div>
              <div className="review-actions">
                <button className="primary" onClick={keep}>Keep v{review.next.n}</button>
                <button onClick={revert}>Revert to v{review.prev.n}</button>
              </div>
              {showPrev && (
                <ol className="prev-expl">
                  {review.prev.explanation.map((l, i) => <li key={i} style={{ paddingLeft: l.depth * 18 }}>{l.num}. {lineText(l)}</li>)}
                </ol>
              )}
            </div>
          )}
          <ExplanationPanel lines={cur.explanation} activeStmt={activeStmt} changedStmts={changed} matchInfo={matchInfo} onHover={onHover} />
          <section className="panel tabs-panel">
            <header className="tabs">
              <button className={tab === 'trace' ? 'active' : ''} onClick={() => setTab('trace')}>Trace</button>
              <button className={tab === 'script' ? 'active' : ''} onClick={() => setTab('script')}>Script</button>
              <button className={tab === 'debug' ? 'active' : ''} onClick={() => setTab('debug')}>Debug</button>
            </header>
            <div className="tab-body">
              {tab === 'trace' && (
                <TracePanel
                  trace={trace}
                  input={input}
                  canUndo={!locked && trace.length > 0}
                  canRedo={!locked && redo.length > 0}
                  focusIds={focusIds}
                  stmtOf={(id) => stmtMap.get(id)?.id}
                  onUndo={undo}
                  onRedo={redoAction}
                  onReplace={(next, what) => commit(next, 'edit', what)}
                />
              )}
              {tab === 'script' && <ScriptView program={program} activeStmt={activeStmt} changed={changed} />}
              {tab === 'debug' && (
                <DebugPanel program={program} state={debug} disabled={running} onStep={step} onRestart={restartDebug} onStop={stopDebug} />
              )}
            </div>
          </section>
        </div>

        <OutputPanel
          input={input}
          demoData={demoData}
          runData={runData}
          running={running}
          progress={progress}
          alerts={alerts}
          canRun={program.body.length > 0 && !debug}
          onInput={setInput}
          onRun={runAll}
          onStop={() => { endSession(); setRunning(false); }}
          onShowAlert={(a) => { setFocusIds(new Set(a.traceIds)); setTab('trace'); }}
        />
      </main>

      {typeReq && (
        <div className="modal-backdrop" onClick={() => setTypeReq(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Enter a value into this field</h3>
            <SourceEditor source={typeReq.source} input={input} onChange={(source) => setTypeReq({ ...typeReq, source })} />
            {!input && <p className="sub">Upload input data (below the page) to fill forms from a table.</p>}
            <div className="review-actions">
              <button className="primary" onClick={confirmType}>Record</button>
              <button onClick={() => setTypeReq(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
