import { useMemo, useState } from "react";
import { BriefPanel } from "./BriefPanel.tsx";
import { CritiquePanel } from "./CritiquePanel.tsx";
import { DocumentView } from "./DocumentView.tsx";
import { RewritePanel } from "./RewritePanel.tsx";
import { ThemesPanel } from "./ThemesPanel.tsx";
import { replaceParagraph, replaceSpan, useAppState } from "./state.ts";
import type { Selection } from "../../shared/types.ts";

type Tab = "rewrite" | "critique" | "themes";

export function App() {
  const { state, dispatch, doc } = useAppState();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tab, setTab] = useState<Tab>("rewrite");
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  const commit = (d: NonNullable<typeof doc>) => {
    dispatch({ type: "commitDoc", doc: d });
    setSelection(null);
  };

  const highlight = useMemo(() => {
    const h: Record<string, number> = {};
    if (tab === "themes" && selectedLabelId) for (const a of state.assignments) if (a.labelId === selectedLabelId) h[a.paragraphId] = a.strength;
    return h;
  }, [tab, selectedLabelId, state.assignments]);

  function focusParagraph(id: string) {
    setFocusId(id);
    document.getElementById(`para-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => setFocusId((f) => (f === id ? null : f)), 1600);
  }

  return (
    <div className="app">
      <header>
        <div className="brand">System X <span className="muted">· writing assistant</span></div>
        {doc && (
          <div className="versions">
            <button disabled={state.docIndex <= 0} onClick={() => { dispatch({ type: "gotoVersion", index: state.docIndex - 1 }); setSelection(null); }}>↶ Undo</button>
            <select value={state.docIndex} onChange={(e) => { dispatch({ type: "gotoVersion", index: Number(e.target.value) }); setSelection(null); }}>
              {state.docHistory.map((_, i) => <option key={i} value={i}>version r5_{i + 1}</option>)}
            </select>
            <button disabled={state.docIndex >= state.docHistory.length - 1} onClick={() => { dispatch({ type: "gotoVersion", index: state.docIndex + 1 }); setSelection(null); }}>Redo ↷</button>
          </div>
        )}
        <button className="ghost" onClick={() => { if (confirm("Clear brief, document and themes?")) { dispatch({ type: "reset" }); setSelection(null); } }}>New</button>
      </header>
      <main>
        <aside className="left">
          <BriefPanel state={state} dispatch={dispatch} hasDoc={!!doc} />
        </aside>
        <section className="center">
          {doc ? (
            <DocumentView doc={doc} selection={selection} onSelect={setSelection} onCommit={commit} highlight={highlight} focusId={focusId} />
          ) : (
            <div className="empty">
              <h2>No document yet</h2>
              <p>Fill in the brief on the left (ask for suggestions if you are unsure), then click <b>Generate draft</b>.</p>
            </div>
          )}
        </section>
        <aside className="right">
          <nav className="tabs">
            {(["rewrite", "critique", "themes"] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "rewrite" ? "Rewrite" : t === "critique" ? "Critique" : "Themes"}
              </button>
            ))}
          </nav>
          <div className="panel">
            {!doc ? (
              <p className="muted">Tools become available once there is a draft.</p>
            ) : (
              <>
                {selection && tab !== "themes" && (
                  <div className="row small muted">
                    Selection in ¶{doc.paragraphs.findIndex((p) => p.id === selection.paragraphId) + 1}
                    <button className="small-btn" onClick={() => setSelection(null)}>clear</button>
                  </div>
                )}
                <div hidden={tab !== "rewrite"}>
                  <RewritePanel
                    doc={doc}
                    brief={state.brief}
                    selection={selection}
                    onApply={(sel, text) => commit(replaceSpan(doc, sel.paragraphId, sel.start, sel.end, sel.text, text))}
                  />
                </div>
                <div hidden={tab !== "critique"}>
                  <CritiquePanel doc={doc} selection={selection} onApply={(pid, text) => commit(replaceParagraph(doc, pid, text))} />
                </div>
                <div hidden={tab !== "themes"}>
                  <ThemesPanel
                    doc={doc}
                    brief={state.brief}
                    labels={state.labels}
                    assignments={state.assignments}
                    stale={state.assignedAtVersion !== state.docIndex}
                    selectedLabelId={selectedLabelId}
                    setSelectedLabelId={setSelectedLabelId}
                    onThemes={(labels, assignments) => dispatch({ type: "setThemes", labels, assignments })}
                    onLabels={(labels) => dispatch({ type: "setLabels", labels })}
                    onApplyParagraph={(pid, text) => commit(replaceParagraph(doc, pid, text))}
                    onFocusParagraph={focusParagraph}
                  />
                </div>
              </>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
