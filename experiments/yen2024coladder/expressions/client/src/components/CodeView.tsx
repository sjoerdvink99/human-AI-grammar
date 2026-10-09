// code (artifact formal) view. Renders highlight_view_1 (P5) and hosts P6 [human modify] of code.
import { useEffect, useMemo, useRef, useState } from "react";
import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import type { Correspondence, LineRange, SelectedPhrase } from "../../../shared/types.ts";
import { correspondencesToHighlights } from "../../../shared/tools.ts";

hljs.registerLanguage("python", python);

interface Props {
  code: string;
  hoverLines: LineRange[];
  selectedPhrase: SelectedPhrase | null;
  correspondences: Correspondence[] | null;
  matching: boolean;
  onClearHighlight: () => void;
  onSave: (code: string) => void;
  disabled: boolean;
}

export default function CodeView(props: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(props.code);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) setDraft(props.code);
  }, [props.code, editing]);

  const lines = props.code.replace(/\n$/, "").split("\n");
  const htmlLines = useMemo(
    () => lines.map((l) => (l ? hljs.highlight(l, { language: "python", ignoreIllegals: true }).value : "&nbsp;")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.code],
  );
  // P5 tool_1 translate: correspondences_1 -> highlight_view_1
  const highlights = useMemo(
    () => correspondencesToHighlights(props.correspondences ?? [], lines.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.correspondences, props.code],
  );
  const hover = new Set<number>();
  props.hoverLines.forEach((r) => {
    for (let l = r.start; l <= r.end; l++) hover.add(l);
  });

  useEffect(() => {
    const first = props.correspondences?.[0]?.startLine ?? props.hoverLines[0]?.start;
    if (!first || !scrollRef.current) return;
    const el = scrollRef.current.querySelector<HTMLElement>(`[data-line="${first}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [props.correspondences, props.hoverLines]);

  if (!props.code.trim()) {
    return <div className="empty">No code yet. Write a task and steps, then press “Generate code”.</div>;
  }

  return (
    <div className="code-view">
      <div className="toolbar">
        {editing ? (
          <>
            <button
              onClick={() => {
                setEditing(false);
                if (draft !== props.code) props.onSave(draft.endsWith("\n") ? draft : draft + "\n");
              }}
            >
              Save code edits
            </button>
            <button className="secondary" onClick={() => (setDraft(props.code), setEditing(false))}>
              Cancel
            </button>
            <span className="hint">Edits update the linked prompt steps automatically.</span>
          </>
        ) : (
          <>
            <button className="secondary" disabled={props.disabled} onClick={() => setEditing(true)}>
              ✎ Edit code
            </button>
            {props.matching && <span className="hint pulse">matching “{props.selectedPhrase?.text}” to code…</span>}
          </>
        )}
      </div>

      {!editing && props.selectedPhrase && props.correspondences && (
        <div className="phrase-panel">
          <div>
            <strong>“{props.selectedPhrase.text}”</strong>{" "}
            {props.correspondences.length === 0 ? "— no corresponding code found." : `↔ ${props.correspondences.length} code region(s)`}
            <button className="link-btn" onClick={props.onClearHighlight}>
              clear
            </button>
          </div>
          <ul>
            {props.correspondences.map((c, i) => (
              <li key={i}>
                <span className="lines-badge phrase">
                  L{c.startLine}
                  {c.endLine !== c.startLine ? `–${c.endLine}` : ""}
                </span>{" "}
                {c.explanation}
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing ? (
        <textarea
          className="code-edit"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Tab") {
              e.preventDefault();
              const el = e.currentTarget;
              const s = el.selectionStart;
              const v = draft.slice(0, s) + "    " + draft.slice(el.selectionEnd);
              setDraft(v);
              requestAnimationFrame(() => el.setSelectionRange(s + 4, s + 4));
            }
          }}
        />
      ) : (
        <div className="code-lines" ref={scrollRef}>
          {htmlLines.map((h, i) => {
            const n = i + 1;
            const expl = highlights.get(n);
            return (
              <div
                key={n}
                data-line={n}
                className={`code-line ${expl ? "hl-phrase" : ""} ${hover.has(n) ? "hl-hover" : ""}`}
                title={expl}
              >
                <span className="ln">{n}</span>
                <code dangerouslySetInnerHTML={{ __html: h }} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
