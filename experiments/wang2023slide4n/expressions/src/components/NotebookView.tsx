// Notebook cells: selection (process 1, human select) and editing (process 5, human modify).
import { useEffect, useRef, useState } from "react";
import type { Cell, CellOutput, Notebook } from "../types";
import { sanitizeTableHtml } from "../pipeline/notebook";

interface Props {
  notebook: Notebook;
  selected: Set<string>;
  onToggle: (cellId: string, extend: boolean) => void;
  onCommit: (cells: Cell[]) => void; // produce the next notebook version
  focusCell: string | null;
}

export function OutputView({ o }: { o: CellOutput }) {
  if (o.kind === "image") return <img className="nb-img" src={`data:${o.mime};base64,${o.data}`} alt="cell output" />;
  if (o.kind === "table") return <div className="nb-table" dangerouslySetInnerHTML={{ __html: sanitizeTableHtml(o.html) }} />;
  return <pre className={o.kind === "error" ? "nb-err" : "nb-text"}>{o.text}</pre>;
}

export function NotebookView({ notebook, selected, onToggle, onCommit, focusCell }: Props) {
  const [draft, setDraft] = useState<Cell[]>(notebook.cells);
  const refs = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => setDraft(notebook.cells), [notebook]);
  useEffect(() => {
    if (focusCell) refs.current.get(focusCell)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusCell]);

  const dirty = draft.some((c, i) => c !== notebook.cells[i]);
  const update = (id: string, patch: Partial<Cell>) => setDraft((d) => d.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  return (
    <div className="notebook">
      <div className="nb-toolbar">
        <span className="muted">{notebook.name} · version {notebook.version}</span>
        <span style={{ flex: 1 }} />
        {dirty && <button onClick={() => setDraft(notebook.cells)}>Discard edits</button>}
        <button className="primary" disabled={!dirty} onClick={() => onCommit(draft)} title="Save the edits as a new notebook version and update linked slides">
          Apply notebook edits
        </button>
      </div>
      {draft.map((cell, i) => (
        <div key={cell.id} ref={(el) => { if (el) refs.current.set(cell.id, el); }}
          className={`nb-cell ${cell.type} ${selected.has(cell.id) ? "selected" : ""} ${cell !== notebook.cells[i] ? "edited" : ""}`}>
          <div className="nb-gutter" onClick={(e) => onToggle(cell.id, e.shiftKey)} title="Click to select, shift-click for a range">
            <input type="checkbox" readOnly checked={selected.has(cell.id)} />
            <span>{cell.type === "code" ? `[${i + 1}]` : "md"}</span>
          </div>
          <div className="nb-body">
            <textarea className={`nb-src ${cell.type}`} value={cell.source} spellCheck={cell.type === "markdown"}
              rows={Math.min(14, cell.source.split("\n").length + 0)}
              onChange={(e) => update(cell.id, { source: e.target.value })} />
            {cell.outputs.map((o, j) => (
              <div key={j} className="nb-out">
                {o.kind === "text" ? (
                  <textarea className="nb-text" value={o.text} rows={Math.min(10, o.text.split("\n").length)}
                    onChange={(e) => update(cell.id, { outputs: cell.outputs.map((x, k) => (k === j ? { kind: "text", text: e.target.value } : x)) })} />
                ) : <OutputView o={o} />}
                <button className="tiny" title="Remove this output"
                  onClick={() => update(cell.id, { outputs: cell.outputs.filter((_, k) => k !== j) })}>×</button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
