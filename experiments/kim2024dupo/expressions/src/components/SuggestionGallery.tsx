// Gallery of exploration_designs / alteration_designs with previews, scores and rules.
import type { ReactNode } from 'react';
import type { Suggestion } from '../types';
import type { PipelineResult } from '../engine/pipeline';
import { ChartView } from './ChartView';
import { formatRule } from '../engine/rules';
import { formatAnswer } from '../engine/solver';

export function ScoreBadge({ s }: { s: Suggestion }) {
  const pens = Object.entries(s.score.penalties).sort((a, b) => b[1] - a[1]);
  return (
    <details className="score">
      <summary>
        <span className="bar"><span style={{ width: `${s.score.total}%` }} /></span>
        <b>{s.score.total.toFixed(0)}</b>
      </summary>
      <ul>{pens.map(([k, v]) => <li key={k}><span>{k}</span><span>−{v}</span></li>)}</ul>
    </details>
  );
}

export function SuggestionCard({ s, actions, highlight }: { s: Suggestion; actions: ReactNode; highlight?: boolean }) {
  return (
    <div className={highlight ? 'card highlight' : 'card'}>
      <div className="card-head">
        <strong>{s.design.label}</strong>
        <ScoreBadge s={s} />
      </div>
      <ChartView design={s.design} displayWidth={150} />
      <details className="rules">
        <summary>{s.rules.length} rule{s.rules.length === 1 ? '' : 's'}</summary>
        <pre className="code">{s.rules.map(formatRule).join('\n')}</pre>
      </details>
      <div className="card-actions">{actions}</div>
    </div>
  );
}

export function PipelineInspector({ result, title }: { result: PipelineResult; title: string }) {
  return (
    <details className="inspector">
      <summary>{title}: {result.candidates.length} answer sets → {result.scored.length} scored → top {result.selected.length}</summary>
      <h4>Search program</h4>
      <pre className="code">{highlight(result.search.text)}</pre>
      <h4>Answer sets (first 12 of {result.candidates.length})</h4>
      <pre className="code small">{result.candidates.slice(0, 12).map(formatAnswer).join('\n')}</pre>
      <h4>Score distribution</h4>
      <Histogram values={result.scored.map((s) => s.score.total)} />
    </details>
  );
}

function highlight(text: string) {
  return text.split('\n').map((line, i) => {
    const [code, comment] = line.split('%');
    const parts = code.split(/(:-|#\w+|choose|group|base)/g);
    return (
      <div key={i}>
        {parts.map((p, j) => (/^(:-|#\w+|choose|group|base)$/.test(p) ? <span key={j} className="kw">{p}</span> : p))}
        {comment !== undefined && <span className="comment">%{comment}</span>}
      </div>
    );
  });
}

function Histogram({ values }: { values: number[] }) {
  const bins = new Array(10).fill(0);
  values.forEach((v) => bins[Math.min(9, Math.floor(v / 10))]++);
  const max = Math.max(1, ...bins);
  return (
    <div className="hist">
      {bins.map((b, i) => (
        <div key={i} title={`${i * 10}–${i * 10 + 10}: ${b}`}>
          <span style={{ height: `${(b / max) * 100}%` }} />
          <small>{i * 10}</small>
        </div>
      ))}
    </div>
  );
}
