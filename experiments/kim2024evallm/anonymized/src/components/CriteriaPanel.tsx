// r3 criteria. Process 5 (write), Process 6 (library → select → modify), Process 7 (model suggestions → select → modify).
import { useState } from "react";
import { useStore } from "../store";
import { api } from "../api";
import { CRITERIA_LIBRARY } from "../../shared/library";
import { composeSuggestRequest, uid } from "../../shared/tools";
import type { Criterion } from "../../shared/types";
import { ErrorNote, Section, useAction } from "./common";

type Mode = null | "write" | "library" | "suggest";

/** Candidate list with checkbox selection ([human select]) and inline editing ([human modify]). */
function CandidateEditor({ candidates, onAdd, onCancel, idLabel }: {
  candidates: Criterion[]; onAdd: (c: Criterion[]) => void; onCancel: () => void; idLabel: string;
}) {
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, Criterion>>({});
  const value = (c: Criterion) => edits[c.id] ?? c;
  const chosen = candidates.filter((c) => picked[c.id]).map(value);
  return (
    <div className="candidates">
      <p className="hint">Tick the criteria you want <code className="rid">{idLabel}</code>, edit them if needed, then add.</p>
      {candidates.map((c) => {
        const v = value(c);
        return (
          <div key={c.id} className={`candidate ${picked[c.id] ? "on" : ""}`}>
            <input type="checkbox" checked={!!picked[c.id]} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.checked })} aria-label={`Select ${c.name}`} />
            <div className="grow">
              {picked[c.id] ? (
                <>
                  <input value={v.name} onChange={(e) => setEdits({ ...edits, [c.id]: { ...v, name: e.target.value } })} />
                  <textarea rows={2} value={v.description} onChange={(e) => setEdits({ ...edits, [c.id]: { ...v, description: e.target.value } })} />
                </>
              ) : (
                <><strong>{v.name}</strong><p>{v.description}</p></>
              )}
            </div>
          </div>
        );
      })}
      <div className="row">
        <button disabled={!chosen.length} onClick={() => onAdd(chosen.map((c) => ({ ...c, id: uid("crit") })))}>Add {chosen.length || ""} criteria</button>
        <button className="ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function CriteriaPanel() {
  const { criteria, prompt, runSettings, set } = useStore();
  const [mode, setMode] = useState<Mode>(null);
  const [draft, setDraft] = useState({ name: "", description: "" });
  const [suggestions, setSuggestions] = useState<Criterion[]>([]); // r18
  const act = useAction();
  const add = (cs: Criterion[]) => { set({ criteria: [...criteria, ...cs] }); setMode(null); };
  const update = (id: string, patch: Partial<Criterion>) => set({ criteria: criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const suggest = () => act.run(async () => {
    setMode("suggest"); setSuggestions([]);
    // [tool_1 compose] r1 + r3 → r17 ; [model_2 generate]~ → r18
    const req = composeSuggestRequest(prompt, criteria);
    setSuggestions(await api.suggestCriteria(req, runSettings.judgeModel));
  });

  return (
    <Section title={`Criteria (${criteria.length})`} id="r3">
      {criteria.map((c) => (
        <details key={c.id} className="criterion">
          <summary><strong>{c.name}</strong><button className="icon" title="Remove" onClick={(e) => { e.preventDefault(); set({ criteria: criteria.filter((x) => x.id !== c.id) }); }}>×</button></summary>
          <input value={c.name} onChange={(e) => update(c.id, { name: e.target.value })} aria-label="Criterion name" />
          <textarea rows={3} value={c.description} onChange={(e) => update(c.id, { description: e.target.value })} aria-label="Criterion definition" />
        </details>
      ))}
      <div className="row wrap">
        <button className={mode === "write" ? "" : "ghost"} onClick={() => setMode(mode === "write" ? null : "write")}>Write</button>
        <button className={mode === "library" ? "" : "ghost"} onClick={() => setMode(mode === "library" ? null : "library")}>From library</button>
        <button className={mode === "suggest" ? "" : "ghost"} onClick={suggest} disabled={act.busy}>{act.busy ? "Suggesting…" : "✦ Suggest"}</button>
      </div>
      <ErrorNote error={act.error} />

      {mode === "write" && ( // Process 5 [human specify]
        <form className="candidates" onSubmit={(e) => { e.preventDefault(); if (draft.name.trim()) { add([{ id: uid("crit"), name: draft.name.trim(), description: draft.description.trim() }]); setDraft({ name: "", description: "" }); } }}>
          <input placeholder="Name, e.g. Mentions order number" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <textarea rows={2} placeholder="Definition: what a good response does" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <button type="submit" disabled={!draft.name.trim()}>Add criterion</button>
        </form>
      )}
      {mode === "library" && ( // Process 6: r15 → select r16 → modify → r3
        <CandidateEditor idLabel="r16" candidates={CRITERIA_LIBRARY.filter((l) => !criteria.some((c) => c.name === l.name))} onAdd={add} onCancel={() => setMode(null)} />
      )}
      {mode === "suggest" && !act.busy && suggestions.length > 0 && ( // Process 7: r18 → select r19 → modify → r3
        <>
          <CandidateEditor key={suggestions[0].id} idLabel="r19" candidates={suggestions} onAdd={add} onCancel={() => setMode(null)} />
          <button className="ghost small" onClick={suggest}>↻ Regenerate suggestions</button>
        </>
      )}
      {mode === "suggest" && act.busy && <p className="muted"><span className="spinner" /> Asking the model for criteria…</p>}
    </Section>
  );
}
