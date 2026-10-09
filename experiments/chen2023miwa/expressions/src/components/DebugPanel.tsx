// Process 3: debugger. [human specify] next_step -> [tool_4 execute] step_result
// -> [tool_4 modify] debug_view, then back to waiting for the next command.
import { useEffect, useRef, useState } from 'react';
import type { DataTable, InputData, NextStep, Script, StepResult } from '../types';
import { executeScript, type Browser } from '../tools/execute';
import { HIGHLIGHT, clearHighlight } from '../tools/match';
import { ScriptView } from './ProgramViews';
import { DataTableView } from './Tables';

/** debug_view: artifact visual */
export interface DebugView {
  currentStmt: string | null;
  log: StepResult[];
  rows: DataTable;
  done: boolean;
}

const EMPTY: DebugView = { currentStmt: null, log: [], rows: { columns: [], rows: [] }, done: false };

/** tool_4 modify: fold one step_result into the debug view. */
export function applyStepToDebugView(view: DebugView, r: StepResult | null): DebugView {
  if (!r) return { ...view, done: true, currentStmt: null };
  const rows = { columns: [...view.rows.columns], rows: [...view.rows.rows] };
  for (const row of r.emitted ?? []) {
    for (const k of Object.keys(row)) if (!rows.columns.includes(k)) rows.columns.push(k);
    rows.rows.push(row);
  }
  return { currentStmt: r.stmtId || view.currentStmt, log: [...view.log, r].slice(-200), rows, done: false };
}

export function DebugPanel({
  script,
  browser,
  inputData,
  onBusy,
}: {
  script: Script;
  browser: () => Browser & { doc(): Document | null };
  inputData: InputData;
  onBusy: (busy: boolean) => void;
}) {
  const gen = useRef<AsyncGenerator<StepResult, DataTable, void> | null>(null);
  const [view, setView] = useState<DebugView>(EMPTY);
  const [busy, setBusy] = useState(false);
  const stopRef = useRef(false);
  const last = view.log[view.log.length - 1];

  // a new program version resets the debugger
  useEffect(() => {
    gen.current = null;
    setView(EMPTY);
  }, [script]);

  const showElement = (r: StepResult) => {
    const doc = browser().doc();
    clearHighlight(doc, HIGHLIGHT.current);
    if (r.element && r.element.ownerDocument === doc) {
      r.element.classList.add(HIGHLIGHT.current);
      r.element.scrollIntoView?.({ block: 'center' });
    }
  };

  async function command(next: NextStep) {
    if (next === 'reset') {
      stopRef.current = true;
      gen.current = null;
      clearHighlight(browser().doc(), HIGHLIGHT.current);
      setView(EMPTY);
      return;
    }
    if (busy) return;
    setBusy(true);
    onBusy(true);
    stopRef.current = false;
    try {
      if (!gen.current) gen.current = executeScript(script, browser(), inputData, { request: 'all_rows' });
      let v = view.done ? EMPTY : view;
      do {
        const r = await gen.current.next();
        if (r.done) {
          v = applyStepToDebugView(v, null);
          gen.current = null;
          setView(v);
          break;
        }
        v = applyStepToDebugView(v, r.value);
        setView(v);
        showElement(r.value);
        if (r.value.error && next === 'continue') break; // pause on problems
        if (next === 'continue') await new Promise((res) => setTimeout(res, 120));
      } while (next === 'continue' && !stopRef.current);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <div className="debug">
      <div className="toolbar">
        <button onClick={() => command('step')} disabled={busy || !script.length}>
          ▶︎ Step
        </button>
        <button onClick={() => command('continue')} disabled={busy || !script.length}>
          ⏩ Continue
        </button>
        <button onClick={() => (busy ? (stopRef.current = true) : command('reset'))}>{busy ? '■ Pause' : '↺ Reset'}</button>
        <span className="muted">{view.done ? 'Finished.' : gen.current ? 'Paused.' : 'Not started — Step runs the first statement.'}</span>
      </div>
      <ScriptView script={script} currentStmt={view.currentStmt} title="Program (current step highlighted)" />
      <section className="card">
        <header className="card-head">
          <h3>Step result</h3>
        </header>
        {last ? (
          <dl className="record">
            <dt>statement</dt>
            <dd>{last.kind}</dd>
            {last.selector && (
              <>
                <dt>selector</dt>
                <dd>
                  <code>{last.selector}</code>
                </dd>
              </>
            )}
            <dt>matched</dt>
            <dd>{last.matched} element(s)</dd>
            {last.value !== undefined && (
              <>
                <dt>value</dt>
                <dd>{last.value || <em className="muted">(empty)</em>}</dd>
              </>
            )}
            <dt>page</dt>
            <dd className="url">{last.url}</dd>
            {last.error && (
              <>
                <dt>problem</dt>
                <dd className="err">{last.error}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="muted">No step executed yet.</p>
        )}
      </section>
      <DataTableView data={view.rows} title="Rows collected so far" emptyText="Nothing scraped yet." />
    </div>
  );
}
