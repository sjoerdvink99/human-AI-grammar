import type { ReactElement } from 'react';
import { findSpans } from '../../../shared/evidence';
import type { Verdict } from '../../../shared/types';

/** highlighted_outputs: output text with evidence fragments marked. */
export function HighlightedText({ text, fragments, variant }: { text: string; fragments: string[]; variant: 'A' | 'B' }) {
  const spans = findSpans(text, fragments);
  const parts: ReactElement[] = [];
  let pos = 0;
  spans.forEach((s, i) => {
    if (s.start > pos) parts.push(<span key={`t${i}`}>{text.slice(pos, s.start)}</span>);
    parts.push(
      <mark key={`m${i}`} className={`ev ev-${variant}`}>
        {text.slice(s.start, s.end)}
      </mark>,
    );
    pos = s.end;
  });
  if (pos < text.length) parts.push(<span key="end">{text.slice(pos)}</span>);
  return <div className="prose">{parts}</div>;
}

export function VerdictBadge({ verdict, small }: { verdict: Verdict; small?: boolean }) {
  const label = verdict === 'tie' ? 'Tie' : `${verdict} better`;
  return <span className={`verdict verdict-${verdict}${small ? ' small' : ''}`}>{label}</span>;
}

export function Progress({ done, total, phase }: { done: number; total: number; phase: string }) {
  const pct = total ? Math.min(100, (done / total) * 100) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
      <span>
        {phase} · {done}/{total}
      </span>
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-label="working" />;
}

export function FileButton({ label, accept, onFile }: { label: string; accept: string; onFile: (f: File) => void }) {
  return (
    <label className="button secondary">
      {label}
      <input
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </label>
  );
}
