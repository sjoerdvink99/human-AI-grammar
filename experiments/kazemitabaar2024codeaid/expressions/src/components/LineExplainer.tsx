// Processes 3, 9, 11: [human select] a line → [tool_1 select] its explanation.
import { useState } from 'react';
import type { ChangeLabel, LineExplanation } from '../../shared/types.ts';
import { HighlightedC } from '../lib.tsx';

const LABEL_NAMES: Record<ChangeLabel, string> = {
  unchanged: '',
  modified: 'needs a change',
  removed: 'should be removed',
  missing_after: 'something missing after this line',
};

interface Props {
  lines: LineExplanation[];
  kind: 'pseudocode' | 'c';
  labels?: ChangeLabel[]; // code_change_labels (process 11)
  title?: string;
  emptyHint?: string;
}

/** tool_1 select: line selection → the explanation of that line. */
export function selectExplanation(lines: LineExplanation[], selection: number | null): string | null {
  if (selection === null) return null;
  return lines.find((l) => l.line === selection)?.explanation || null;
}

export function LineExplainer({ lines, kind, labels, title, emptyHint }: Props) {
  const [pinned, setPinned] = useState<number | null>(null); // line_selection (click)
  const [hovered, setHovered] = useState<number | null>(null); // line_selection (hover preview)
  const selection = hovered ?? pinned;
  const selectedExplanation = selectExplanation(lines, selection);
  const width = String(lines.length).length;

  return (
    <div className="line-explainer">
      {title && <div className="panel-title">{title}</div>}
      <div className="hint">{emptyHint ?? 'Hover or click a highlighted line to see its explanation.'}</div>
      <div className="explainer-grid">
        <pre className={`code-block ${kind}`} onMouseLeave={() => setHovered(null)}>
          {lines.map((l) => {
            const label = labels?.[l.line];
            const has = !!l.explanation;
            const cls = ['code-line', has ? 'has-expl' : '', selection === l.line ? 'selected' : '', label && label !== 'unchanged' ? `label-${label}` : '']
              .filter(Boolean).join(' ');
            return (
              <div
                key={l.line}
                className={cls}
                onMouseEnter={() => has && setHovered(l.line)}
                onClick={() => has && setPinned(pinned === l.line ? null : l.line)}
                title={label && label !== 'unchanged' ? LABEL_NAMES[label] : undefined}
              >
                <span className="ln">{String(l.line + 1).padStart(width)}</span>
                <span className="lt">{kind === 'c' ? <HighlightedC line={l.text} /> : l.text || ' '}</span>
                {label && label !== 'unchanged' && <span className={`badge badge-${label}`}>{LABEL_NAMES[label]}</span>}
              </div>
            );
          })}
        </pre>
        <aside className={`explanation-card ${selectedExplanation ? '' : 'muted'}`}>
          {selectedExplanation ? (
            <>
              <div className="card-kicker">Line {selection! + 1}{pinned === selection ? ' · pinned' : ''}</div>
              <p>{selectedExplanation}</p>
            </>
          ) : (
            <p>No line selected.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
