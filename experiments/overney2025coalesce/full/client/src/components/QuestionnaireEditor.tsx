// Process 3 (Manually edit questionnaire): direct editing of the questionnaire artifact.
// Also hosts the [human select] affordances that start processes 4, 5 and 6.
import { useState } from "react";
import type { EditorApi } from "./Editor";
import type { AssistMode } from "./AssistPanel";
import * as Q from "../qops";
import { RESPONSE_FORMATS, type Cell, type CellRef, type ResponseFormat, type Section } from "../../../shared/schemas";

type Props = {
  ed: EditorApi;
  selected: CellRef | null;
  highlight: Set<string>;
  onSelect: (ref: CellRef | null) => void;
  onAssist: (ref: CellRef, mode: AssistMode) => void;
};

export function QuestionnaireEditor({ ed, selected, highlight, onSelect, onAssist }: Props) {
  const q = ed.questionnaire;
  let qNum = 0;
  return (
    <div className="doc">
      <input
        className="doc-title"
        value={q.title}
        onChange={(e) => ed.commit(Q.setTitle(q, e.target.value), "title")}
        aria-label="Questionnaire title"
      />
      {q.sections.map((section, si) => (
        <SectionView
          key={section.id}
          section={section}
          index={si}
          count={q.sections.length}
          ed={ed}
          startNumber={(() => {
            const start = qNum;
            qNum += section.cells.filter((c) => c.kind === "question").length;
            return start;
          })()}
          selected={selected}
          highlight={highlight}
          onSelect={onSelect}
          onAssist={onAssist}
        />
      ))}
      <button className="add-section" onClick={() => ed.commit(Q.addSection(q))}>
        + Add section
      </button>
    </div>
  );
}

function SectionView(props: Omit<Props, "ed"> & { ed: EditorApi; section: Section; index: number; count: number; startNumber: number }) {
  const { ed, section } = props;
  const q = ed.questionnaire;
  const secs = section.cells.reduce((t, c) => t + (c.timeEstimateSec ?? 0), 0);
  let n = props.startNumber;
  return (
    <section className="q-section">
      <div className="q-section-head">
        <span className="section-index">Section {props.index + 1}</span>
        <input
          className="section-title"
          value={section.title}
          onChange={(e) => ed.commit(Q.updateSection(q, section.id, { title: e.target.value }), "sec:" + section.id)}
          aria-label="Section title"
        />
        <span className="muted small nowrap">{Math.round(secs / 6) / 10} min</span>
        <div className="icon-row">
          <button className="icon" title="Move section up" disabled={props.index === 0} onClick={() => ed.commit(Q.moveSection(q, section.id, -1))}>↑</button>
          <button className="icon" title="Move section down" disabled={props.index === props.count - 1} onClick={() => ed.commit(Q.moveSection(q, section.id, 1))}>↓</button>
          <button
            className="icon danger"
            title="Delete section"
            onClick={() => {
              if (section.cells.length === 0 || confirm(`Delete section "${section.title}" and its ${section.cells.length} cells?`))
                ed.commit(Q.deleteSection(q, section.id));
            }}
          >
            ✕
          </button>
        </div>
      </div>
      {section.cells.map((cell) => {
        if (cell.kind === "question") n++;
        return (
          <CellView
            key={cell.id}
            {...props}
            cell={cell}
            number={cell.kind === "question" ? n : null}
            refx={{ sectionId: section.id, cellId: cell.id }}
          />
        );
      })}
      <div className="add-cell-row">
        <button
          className="ghost small"
          onClick={() => {
            const { q: nq, id } = Q.addCell(q, section.id, { kind: "question", text: "New question", format: "open", options: [], timeEstimateSec: 30, explanation: "" });
            ed.commit(nq);
            props.onSelect({ sectionId: section.id, cellId: id });
          }}
        >
          + Question
        </button>
        <button className="ghost small" onClick={() => ed.commit(Q.addCell(q, section.id, { kind: "text", text: "Text", timeEstimateSec: 10 }).q)}>
          + Text
        </button>
      </div>
    </section>
  );
}

function CellView(props: Omit<Props, "ed"> & { ed: EditorApi; cell: Cell; refx: CellRef; number: number | null }) {
  const { ed, cell, refx } = props;
  const q = ed.questionnaire;
  const [showWhy, setShowWhy] = useState(false);
  const isSel = props.selected?.cellId === cell.id;
  const patch = (p: Partial<Cell>, key?: string) => ed.commit(Q.updateCell(q, refx, p), key ? `${key}:${cell.id}` : undefined);
  const needsOptions = cell.format === "single choice" || cell.format === "multiple choice" || cell.format === "scale";

  const tools = (
    <div className="icon-row">
      <button className="icon" title="Move up" onClick={() => { const r = Q.moveCell(q, refx, -1); ed.commit(r.q); }}>↑</button>
      <button className="icon" title="Move down" onClick={() => { const r = Q.moveCell(q, refx, 1); ed.commit(r.q); }}>↓</button>
      <button
        className="icon danger"
        title="Delete"
        onClick={() => {
          ed.commit(Q.deleteCell(q, refx));
          if (isSel) props.onSelect(null);
        }}
      >
        ✕
      </button>
    </div>
  );

  if (cell.kind === "text")
    return (
      <div data-cell={cell.id} className={"cell text-cell" + (props.highlight.has(cell.id) ? " hl" : "")}>
        <textarea rows={Math.max(1, Math.ceil(cell.text.length / 90))} value={cell.text} onChange={(e) => patch({ text: e.target.value }, "text")} aria-label="Text cell" />
        <TimeInput value={cell.timeEstimateSec} onChange={(v) => patch({ timeEstimateSec: v }, "time")} />
        {tools}
      </div>
    );

  return (
    <div
      data-cell={cell.id}
      className={"cell q-cell" + (isSel ? " selected" : "") + (props.highlight.has(cell.id) ? " hl" : "")}
      onClick={() => props.onSelect(refx)}
    >
      <div className="q-head">
        <span className="q-num">Q{props.number}</span>
        <textarea
          className="q-text"
          rows={Math.max(1, Math.ceil(cell.text.length / 70))}
          value={cell.text}
          onChange={(e) => patch({ text: e.target.value }, "text")}
          aria-label="Question wording"
        />
        {tools}
      </div>
      <div className="q-meta">
        <select value={cell.format ?? "open"} onChange={(e) => patch({ format: e.target.value as ResponseFormat })} aria-label="Response format">
          {RESPONSE_FORMATS.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <TimeInput value={cell.timeEstimateSec} onChange={(v) => patch({ timeEstimateSec: v }, "time")} />
        {cell.explanation ? (
          <button className="link small" onClick={(e) => { e.stopPropagation(); setShowWhy(!showWhy); }}>
            {showWhy ? "Hide rationale" : "Why this question?"}
          </button>
        ) : null}
        <span className="spacer" />
        <button className="chip" title="Generate three alternative wordings" onClick={(e) => { e.stopPropagation(); props.onAssist(refx, "reword"); }}>
          ✦ Reword
        </button>
        <button className="chip" title="Describe a specific change" onClick={(e) => { e.stopPropagation(); props.onAssist(refx, "custom"); }}>
          ✎ Custom reword
        </button>
        <button className="chip" title="Check readability, bias and specificity" onClick={(e) => { e.stopPropagation(); props.onAssist(refx, "check"); }}>
          ✓ Check
        </button>
      </div>
      {showWhy && <p className="why">{cell.explanation}</p>}
      {needsOptions && (
        <OptionsEditor options={cell.options ?? []} onChange={(options) => patch({ options }, "opts")} />
      )}
    </div>
  );
}

function TimeInput({ value, onChange }: { value?: number; onChange: (v: number) => void }) {
  return (
    <label className="time-input" title="Time estimate in seconds" onClick={(e) => e.stopPropagation()}>
      ⏱
      <input type="number" min={0} step={5} value={value ?? 0} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} />
      s
    </label>
  );
}

function OptionsEditor({ options, onChange }: { options: string[]; onChange: (o: string[]) => void }) {
  return (
    <ul className="options">
      {options.map((o, i) => (
        <li key={i}>
          <span className="bullet">○</span>
          <input value={o} onChange={(e) => onChange(options.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Option ${i + 1}`} />
          <button className="icon" title="Remove option" onClick={() => onChange(options.filter((_, j) => j !== i))}>✕</button>
        </li>
      ))}
      <li>
        <button className="link small" onClick={() => onChange([...options, `Option ${options.length + 1}`])}>
          + Add option
        </button>
      </li>
    </ul>
  );
}
