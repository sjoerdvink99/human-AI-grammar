// debug_view (process 3): current statement, highlighted element (drawn on the page by App) and
// intermediate results. "Step" is next_step; each press runs one statement through tool_4.
import { Fragment } from 'react';
import type { Program } from '../lib/dsl.ts';
import type { StepResult } from '../lib/interpreter.ts';
import type { DataTable } from '../lib/types.ts';
import { DataGrid } from './DataGrid.tsx';
import { ScriptView } from './ScriptView.tsx';

export interface DebugState {
  results: StepResult[];
  table: DataTable;
  finished: boolean;
  busy: boolean;
}

interface Props {
  program: Program;
  state: DebugState | null;
  disabled: boolean;
  onStep(): void;
  onRestart(): void;
  onStop(): void;
}

export function DebugPanel({ program, state, disabled, onStep, onRestart, onStop }: Props) {
  const last = state?.results.at(-1) ?? null;
  return (
    <div className="debug">
      <div className="toolbar">
        <button className="primary" onClick={onStep} disabled={disabled || !program.body.length || state?.busy || state?.finished}>
          ⏭ Step
        </button>
        <button onClick={onRestart} disabled={disabled || !program.body.length || state?.busy}>⟲ Restart</button>
        <button onClick={onStop} disabled={!state}>■ Stop debugging</button>
        <span className="sub">
          {!state ? 'Press Step to execute the script one statement at a time on the page.' : state.finished ? 'Finished — the script ran to the end.' : state.busy ? 'Executing…' : `Executed ${state.results.length} step${state.results.length === 1 ? '' : 's'}.`}
        </span>
      </div>
      <div className="debug-grid">
        <ScriptView program={program} activeStmt={last?.stmtId} />
        <div className="debug-side">
          <div>
          <h3>Current statement</h3>
          {last ? (
            <dl className="kv">
              <dt>Statement</dt><dd className="mono">{last.stmtId} · {last.op}</dd>
              {last.xpath && (<><dt>Element</dt><dd className="mono small">{last.xpath}</dd></>)}
              {last.value !== undefined && (<><dt>Value</dt><dd>{last.value || <i>(empty)</i>}</dd></>)}
              <dt>Status</dt><dd className={last.ok ? 'ok' : 'bad'}>{last.ok ? 'ok' : last.error}</dd>
              {Object.entries(last.bindings).map(([k, v]) => (<Fragment key={k}><dt>{k}</dt><dd className="mono small">{v}</dd></Fragment>))}
              {last.row !== null && (<><dt>input row</dt><dd>{last.row + 1}</dd></>)}
            </dl>
          ) : (
            <p className="empty">Nothing executed yet.</p>
          )}
          </div>
          <div>
          <h3>Intermediate results</h3>
          {state && state.table.rows.length ? <DataGrid table={state.table} max={8} /> : <p className="empty">No values yet.</p>}
          <h3>Step log</h3>
          <ol className="log" reversed>
            {[...(state?.results ?? [])].reverse().slice(0, 30).map((r) => (
              <li key={r.n} className={r.ok ? '' : 'bad'}>
                <span className="mono">{r.stmtId}</span> {r.op} {r.value ? `→ ${r.value}` : ''} {r.error ? `(${r.error})` : ''}
              </li>
            ))}
          </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
