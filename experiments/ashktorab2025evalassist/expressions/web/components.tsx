import type { ReactNode } from 'react';
import { EVALUATORS, type ContextVar, type EvaluatorId } from '../shared/types.ts';

/** [human select] -> *_evaluator */
export function EvaluatorSelect({ value, onChange, disabled }: { value: EvaluatorId; onChange: (v: EvaluatorId) => void; disabled?: boolean }) {
  return (
    <label className="field">
      <span className="field-label">Judge model (evaluator)</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as EvaluatorId)}>
        {EVALUATORS.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** [human specify] -> *_context */
export function ContextEditor({ value, onChange }: { value: ContextVar[]; onChange: (v: ContextVar[]) => void }) {
  const set = (i: number, patch: Partial<ContextVar>) => onChange(value.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  return (
    <div className="panel-section">
      <h3>Context</h3>
      <p className="hint">Information the judge sees alongside each response (e.g. the question it answers). Empty entries are ignored.</p>
      {value.map((v, i) => (
        <div key={i} className="context-var">
          <div className="row">
            <input className="ctx-name" placeholder="name" value={v.name} onChange={(e) => set(i, { name: e.target.value })} />
            <button className="icon" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
          <textarea rows={2} placeholder="value" value={v.value} onChange={(e) => set(i, { value: e.target.value })} />
        </div>
      ))}
      <button className="link" onClick={() => onChange([...value, { name: '', value: '' }])}>
        + Add context variable
      </button>
    </div>
  );
}

export const DIRECT_STEPS: [string, string][] = [
  ['compose', 'Compose judge requests'],
  ['generate', 'Judge writes assessments'],
  ['extract', 'Extract explanations'],
  ['evaluate', 'Score options'],
  ['select', 'Select judgments'],
  ['modify', 'Reorder options (bias check)'],
  ['generate_reordered', 'Judge re-assesses (reordered)'],
  ['evaluate_reordered', 'Score options (reordered)'],
  ['select_reordered', 'Select judgments (reordered)'],
  ['results', 'Compare with expected'],
];
export const PAIRWISE_STEPS: [string, string][] = [
  ['compose', 'Compose pair requests'],
  ['generate', 'Judge compares pairs'],
  ['extract', 'Extract explanations'],
  ['evaluate', 'Score A vs B'],
  ['select', 'Select pair winners'],
  ['modify', 'Swap A/B (bias check)'],
  ['generate_reordered', 'Judge compares swapped pairs'],
  ['evaluate_reordered', 'Score swapped pairs'],
  ['select_reordered', 'Select swapped winners'],
  ['results', 'Rank and compare with expected'],
];

export type StepStatus = Record<string, { status: 'start' | 'done'; count: number }>;

export function ProgressSteps({ steps, status, total }: { steps: [string, string][]; status: StepStatus; total: number }) {
  return (
    <ol className="progress">
      {steps.map(([id, label]) => {
        const s = status[id];
        const cls = !s ? 'pending' : s.status === 'done' ? 'done' : 'running';
        return (
          <li key={id} className={cls}>
            <span className="dot" />
            {label}
            {s && s.status === 'start' && total > 0 && id !== 'compose' && id !== 'modify' && id !== 'results' && (
              <span className="count">
                {' '}
                {s.count}/{total}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ScoreBars({ scores, highlight }: { scores: Record<string, number>; highlight?: string }) {
  return (
    <div className="bars">
      {Object.entries(scores).map(([k, v]) => (
        <div key={k} className={'bar-row' + (k === highlight ? ' hl' : '')}>
          <span className="bar-label">{k}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${Math.round(v * 100)}%` }} />
          </span>
          <span className="bar-val">{v.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

export function Badge({ kind, children, title }: { kind: 'ok' | 'bad' | 'warn' | 'neutral'; children: ReactNode; title?: string }) {
  return (
    <span className={`badge ${kind}`} title={title}>
      {children}
    </span>
  );
}

export function Summary({ s, label }: { s: { total: number; withExpected: number; agreements: number; positionalBias: number }; label: string }) {
  return (
    <div className="summary">
      <div>
        <b>
          {s.agreements}/{s.withExpected}
        </b>{' '}
        agree with expected
      </div>
      <div>
        <b>{s.positionalBias}</b> {label} with positional bias
      </div>
    </div>
  );
}

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
