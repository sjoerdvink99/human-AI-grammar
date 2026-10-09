import { useEffect, useLayoutEffect, useRef } from "react";
import { useStore } from "../store";
import { matchSpanToNode, replaceSectionText } from "../../../shared/outline";
import type { DraftSection, DraftSpan } from "../../../shared/types";

/** r13 draft view. P11 direct editing; P15 draft span → outline node; launch point for P6/P8/P13. */
export function DraftPanel() {
  const store = useStore();
  const { ws, ui, undoDraft, openFlow } = store;
  const span = ui.draftSpan;

  if (!ws.draft.length)
    return (
      <section className="panel draft">
        <header>
          <h2>Draft</h2>
        </header>
        <div className="empty">The draft appears here once you write it from the outline.</div>
      </section>
    );

  return (
    <section className="panel draft">
      <header>
        <h2>Draft</h2>
        <div className="tools">
          <span className="hint">{ws.draft.reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0)} words</span>
          <button className="ghost" onClick={undoDraft} disabled={!ws.draftHistory.length}>
            ↶ Undo
          </button>
        </div>
      </header>
      {span && (
        <div className="sel-bar floating">
          <div className="sel-preview">“{span.text.length > 90 ? span.text.slice(0, 90) + "…" : span.text}”</div>
          {ui.matchedNode && <div className="hint">↔ outline: {ui.matchedNode.text}</div>}
          <div className="row wrap">
            <button onClick={() => openFlow({ kind: "critique", span })} title="P8">
              Critique & revise
            </button>
            <button onClick={() => openFlow({ kind: "rewrite", span })} title="P13/P14">
              Rewrite with instruction
            </button>
            <button onClick={() => openFlow({ kind: "brainstorm", span, focus: span.text })} title="P6">
              Brainstorm
            </button>
          </div>
        </div>
      )}
      <div className="doc">
        <h1 className="doc-title">{ws.outline?.text}</h1>
        {ws.draft.map((s) => (
          <Section key={s.nodeId} s={s} />
        ))}
      </div>
    </section>
  );
}

function Section({ s }: { s: DraftSection }) {
  const store = useStore();
  const { ws, ui, editDraftInPlace, snapshotDraft } = store;
  const ta = useRef<HTMLTextAreaElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const hl = ui.matchedSpan?.nodeId === s.nodeId ? ui.matchedSpan : null;

  useLayoutEffect(() => {
    const t = ta.current;
    if (t) {
      t.style.height = "auto";
      t.style.height = t.scrollHeight + "px";
    }
  }, [s.text]);
  useEffect(() => {
    if (hl) wrap.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [hl]);

  // P11 / P15: [human select] a span; [tool match] it to an outline node
  const readSel = () => {
    const t = ta.current;
    if (!t || !ws.outline) return;
    if (t.selectionStart === t.selectionEnd) return;
    // snap to whole words so replacements never split a word
    let start = t.selectionStart;
    let end = t.selectionEnd;
    const v = t.value;
    while (start > 0 && /\w/.test(v[start - 1]) && /\w/.test(v[start])) start--;
    while (end < v.length && /\w/.test(v[end - 1]) && /\w/.test(v[end])) end++;
    while (start < end && /\s/.test(v[start])) start++;
    while (end > start && /\s/.test(v[end - 1])) end--;
    const span: DraftSpan = { nodeId: s.nodeId, start, end, text: v.slice(start, end) };
    if (!span.text.trim()) return;
    store.setUi({ draftSpan: span, matchedNode: matchSpanToNode(ws.outline, span) ?? null, matchedSpan: null, selectedNodeId: null });
  };

  return (
    <div className={`section ${hl ? "hl" : ""}`} ref={wrap}>
      <h3 className="sec-h">{s.heading}</h3>
      <div className="hl-wrap">
        <div className="backdrop" aria-hidden>
          {hl ? (
            <>
              {s.text.slice(0, hl.start)}
              <mark>{s.text.slice(hl.start, hl.end)}</mark>
              {s.text.slice(hl.end)}
              {"\n"}
            </>
          ) : (
            s.text + "\n"
          )}
        </div>
        <textarea
          ref={ta}
          value={s.text}
          spellCheck
          onChange={(e) => {
            if (!dirty.current) {
              snapshotDraft();
              dirty.current = true;
              setTimeout(() => (dirty.current = false), 4000);
            }
            editDraftInPlace(replaceSectionText(ws.draft, s.nodeId, e.target.value));
            if (ui.draftSpan || ui.matchedSpan) store.setUi({ draftSpan: null, matchedSpan: null });
          }}
          onMouseUp={readSel}
          onKeyUp={(e) => e.shiftKey && readSel()}
        />
      </div>
    </div>
  );
}
