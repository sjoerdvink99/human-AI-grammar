import { useEffect, useMemo, useRef, useState } from 'react';
import hljs from 'highlight.js/lib/core';
import python from 'highlight.js/lib/languages/python';
import type { Cell, CellRelevance, Notebook } from '../../../shared/types';
import { relevanceTo } from '../../../shared/relevance';
import OutputView from './OutputView';

hljs.registerLanguage('python', python);

// notebook_1 (artifact multimodal). Cells are selectable (process 1 [human select]) and code is editable
// (process 5 [human modify] notebook_1 -> notebook_2).
interface Props {
  notebook: Notebook;
  relevance: CellRelevance | null;
  selected: string[];
  highlighted: string[];
  focusCell: string | null;
  onToggle: (id: string) => void;
  onEditCell: (id: string, source: string) => void;
}

export default function NotebookPanel({ notebook, relevance, selected, highlighted, focusCell, onToggle, onEditCell }: Props) {
  const refs = useRef(new Map<string, HTMLDivElement>());
  const scores = useMemo(() => (relevance ? relevanceTo(relevance, selected) : {}), [relevance, selected]);
  useEffect(() => {
    if (focusCell) refs.current.get(focusCell)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusCell]);

  return (
    <div className="notebook">
      {notebook.cells.map((c, i) => (
        <div
          key={c.id}
          ref={(el) => {
            if (el) refs.current.set(c.id, el);
          }}
          className={[
            'cell',
            c.type,
            selected.includes(c.id) ? 'selected' : '',
            highlighted.includes(c.id) ? 'linked' : '',
            focusCell === c.id ? 'focus' : '',
          ].join(' ')}
          style={scores[c.id] && !selected.includes(c.id) ? { boxShadow: `inset 4px 0 0 rgba(255,146,43,${0.3 + 0.7 * scores[c.id]})` } : undefined}
        >
          <div className="cell-gutter">
            <input type="checkbox" checked={selected.includes(c.id)} onChange={() => onToggle(c.id)} aria-label={`Select cell ${i + 1}`} />
            <span className="cell-num">{c.type === 'code' ? `[${c.executionCount ?? ' '}]` : 'md'}</span>
          </div>
          <div className="cell-body">
            <CellSource cell={c} onEdit={(s) => onEditCell(c.id, s)} />
            {c.outputs.length > 0 && (
              <div className="cell-outputs">
                {c.outputs.map((o, k) => (
                  <OutputView key={k} output={o} />
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function CellSource({ cell, onEdit }: { cell: Cell; onEdit: (s: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(cell.source);
  useEffect(() => setDraft(cell.source), [cell.source]);
  const html = useMemo(
    () => (cell.type === 'code' ? hljs.highlight(cell.source || ' ', { language: 'python' }).value : ''),
    [cell.source, cell.type],
  );
  if (editing) {
    return (
      <div className="cell-edit">
        <textarea
          value={draft}
          rows={Math.max(3, draft.split('\n').length + 1)}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onEdit(draft);
              setEditing(false);
            } else if (e.key === 'Escape') {
              setDraft(cell.source);
              setEditing(false);
            }
          }}
        />
        <div className="row">
          <button className="small primary" onClick={() => (onEdit(draft), setEditing(false))}>Save (Shift+Enter)</button>
          <button className="small" onClick={() => (setDraft(cell.source), setEditing(false))}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div className="cell-source" onDoubleClick={() => setEditing(true)} title="Double-click to edit">
      {cell.type === 'code' ? (
        <pre className="code"><code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /></pre>
      ) : (
        <div className="markdown">{renderMarkdown(cell.source)}</div>
      )}
      <button className="edit-btn small" onClick={() => setEditing(true)}>Edit</button>
    </div>
  );
}

function renderMarkdown(src: string) {
  return src.split('\n').map((line, i) => {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(h[1].length + 1, 6);
      const Tag = `h${level}` as 'h2';
      return <Tag key={i}>{h[2]}</Tag>;
    }
    return line.trim() ? <p key={i}>{line}</p> : null;
  });
}
