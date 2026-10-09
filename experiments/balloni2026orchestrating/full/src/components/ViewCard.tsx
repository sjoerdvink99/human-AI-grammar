// One item of views_1* with the evaluation shown next to it: score, question graph + answers, view prompt, optimized prompt.
import { useState, type ReactElement } from 'react';
import type { OptimizedPrompt, QuestionGraph, Score, View, ViewAnswers, ViewPrompt } from '../../shared/types';
import { VIEWPOINT_SPECS } from '../../shared/types';

interface Props {
  view: View;
  viewPrompt?: ViewPrompt;
  graph?: QuestionGraph;
  answers?: ViewAnswers;
  score?: Score;
  optimized?: OptimizedPrompt;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
}

export function scoreClass(s?: number) {
  if (s === undefined) return '';
  return s >= 1 ? 'good' : s >= 0.6 ? 'mid' : 'bad';
}

function QuestionTree({ graph, answers, score }: { graph: QuestionGraph; answers?: ViewAnswers; score?: Score }) {
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const q of graph.questions) {
    const parent = q.dependsOn[q.dependsOn.length - 1];
    if (parent) children.set(parent, [...(children.get(parent) ?? []), q.id]);
    else roots.push(q.id);
  }
  const status = (id: string) =>
    score?.passed.includes(id) ? 'pass' : score?.skipped.includes(id) ? 'skip' : score?.failed.includes(id) ? 'fail' : 'pending';
  const icon = { pass: '✓', fail: '✗', skip: '⊘', pending: '·' } as const;
  const render = (id: string): ReactElement => {
    const q = graph.questions.find((x) => x.id === id)!;
    const st = status(id);
    return (
      <li key={id}>
        <span className={`q ${st}`} title={st === 'skip' ? 'answered yes, but a question it depends on failed' : answers?.answers[id] ?? ''}>
          <b>{icon[st]}</b> {q.question}
        </span>
        {children.get(id) && <ul>{children.get(id)!.map(render)}</ul>}
      </li>
    );
  };
  return <ul className="qtree">{roots.map(render)}</ul>;
}

export function ViewCard({ view, viewPrompt, graph, answers, score, optimized, selectable, selected, onToggle }: Props) {
  const [open, setOpen] = useState(false);
  const spec = VIEWPOINT_SPECS[view.viewpoint];
  return (
    <div className={`view-card ${selected ? 'selected' : ''} ${selectable ? 'selectable' : ''}`}>
      <div className="view-img" onClick={selectable ? onToggle : undefined} title={selectable ? 'Click to select this view for refinement' : ''}>
        <img src={view.png} alt={spec.label} />
        {selectable && <span className="check">{selected ? '✓' : ''}</span>}
      </div>
      <div className="view-head">
        <strong>{spec.label}</strong>
        <span className="muted small">
          az {spec.azimuth}° · el {spec.elevation}°
        </span>
        <span className="spacer" />
        {score && <span className={`badge ${scoreClass(score.score)}`}>{Math.round(score.score * 100)}%</span>}
      </div>
      {score && (
        <div className="bar">
          <div className={scoreClass(score.score)} style={{ width: `${score.score * 100}%` }} />
        </div>
      )}
      {optimized && (
        <div className="optimized">
          <span className="tag">Optimized prompt</span> {optimized.prompt}
        </div>
      )}
      {(viewPrompt || graph) && (
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? 'Hide evaluation' : 'Show evaluation'}
        </button>
      )}
      {open && (
        <div className="details">
          {viewPrompt && (
            <p className="small">
              <span className="tag">Expected</span> {viewPrompt.prompt}
            </p>
          )}
          {graph && <QuestionTree graph={graph} answers={answers} score={score} />}
        </div>
      )}
    </div>
  );
}
