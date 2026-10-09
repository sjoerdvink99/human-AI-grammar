import { useState } from 'react';
import type { MatchedTrope, StoryBlock } from '../../shared/types.ts';

// ---------- pipeline progress ----------
export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';
export interface StepState {
  key: string;
  label: string; // the design's transformation, e.g. "[tool match] → seed_trope"
  status: StepStatus;
}

export function StepList({ steps }: { steps: StepState[] }) {
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.key} className={`step step-${s.status}`}>
          <span className="step-dot" aria-hidden>
            {s.status === 'done' ? '✓' : s.status === 'error' ? '!' : s.status === 'running' ? <span className="spinner" /> : '·'}
          </span>
          <span className="step-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

export const setStep = (steps: StepState[], key: string, status: StepStatus): StepState[] =>
  steps.map((s) => (s.key === key ? { ...s, status } : s));

/** After a reload, steps that were running can never finish: mark them as interrupted. */
export function markInterrupted<R extends { steps: StepState[]; error?: string }>(runs: R[]): R[] {
  return runs.map((r) =>
    r.steps.some((s) => s.status === 'running')
      ? { ...r, error: r.error ?? 'Interrupted (page was reloaded).', steps: r.steps.map((s) => (s.status === 'running' ? { ...s, status: 'error' as const } : s)) }
      : r,
  );
}

export function TropeCard({ label, matched }: { label: string; matched: MatchedTrope }) {
  return (
    <div className="trope-card">
      <div className="trope-card-head">
        <span className="muted small">{label}</span>
        <span className="cat-chip">{matched.trope.category}</span>
      </div>
      <strong>{matched.trope.name}</strong>
      <p className="small">{matched.trope.description}</p>
      <p className="muted small">
        {matched.reason}
        {matched.score > 0 && ` Similarity ${(matched.score * 100).toFixed(0)}%.`}
      </p>
    </div>
  );
}

export function Collapsible({ title, children, defaultOpen = false }: { title: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="collapsible">
      <button className="collapsible-head" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'}</span> {title}
      </button>
      {open && <div className="collapsible-body">{children}</div>}
    </div>
  );
}

export function TargetBanner({ block, label, hint }: { block: StoryBlock | undefined; label: string; hint: string }) {
  return (
    <div className={`target-banner ${block ? '' : 'empty'}`}>
      <span className="muted small">{label}</span>
      {block ? (
        <div>
          <span className={`kind-chip kind-${block.kind}`}>{block.kind}</span> <strong>{block.title || 'Untitled'}</strong>
        </div>
      ) : (
        <div className="muted">{hint}</div>
      )}
    </div>
  );
}

// ---------- inspirations: P2/P3 [human modify] → canvas_2 ----------
export type ApplyMode = 'replace' | 'append' | 'new';
export interface AppliedRecord {
  mode: ApplyMode;
  blockId: string;
  prevText?: string; // kept so a replace/append can be reverted
}

interface InspirationCardProps {
  title: string;
  fields: { label: string; value: string }[];
  blockText: string;
  applied?: AppliedRecord;
  canApply: boolean;
  onApply: (text: string, mode: ApplyMode) => void;
  onRevert: () => void;
}

export function InspirationCard({ title, fields, blockText, applied, canApply, onApply, onRevert }: InspirationCardProps) {
  const [text, setText] = useState(blockText);
  return (
    <div className={`insp-card ${applied ? 'applied' : ''}`}>
      <div className="insp-title">{title}</div>
      {fields.map((f) => (
        <p key={f.label} className="small">
          <span className="muted">{f.label}: </span>
          {f.value}
        </p>
      ))}
      <label className="muted small">Block text (edit before applying)</label>
      <textarea value={text} rows={4} onChange={(e) => setText(e.target.value)} />
      {applied ? (
        <div className="insp-actions">
          <span className="ok small">
            ✓ {applied.mode === 'new' ? 'Added as a new linked block' : applied.mode === 'append' ? 'Appended to block' : 'Replaced block text'}
          </span>
          {applied.mode !== 'new' && (
            <button className="ghost small" onClick={onRevert}>
              Revert
            </button>
          )}
        </div>
      ) : (
        <div className="insp-actions">
          <button className="small" disabled={!canApply} onClick={() => onApply(text, 'replace')}>
            Replace block text
          </button>
          <button className="ghost small" disabled={!canApply} onClick={() => onApply(text, 'append')}>
            Append
          </button>
          <button className="ghost small" disabled={!canApply} onClick={() => onApply(text, 'new')}>
            New linked block
          </button>
        </div>
      )}
    </div>
  );
}
