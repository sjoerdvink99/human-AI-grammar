// Process 2: (r7_1: artifact record) → [human modify] → (r7_2: artifact record)
import { useEffect, useState } from "react";
import { Empty, Panel } from "../components/Step";
import { useProject } from "../store";
import { NARRATIVE_ROLES, OutlineSchema, last, type Outline, type OutlineSection } from "../../shared/types";

export function OutlineView() {
  const { project, update } = useProject();
  const versions = project.outlineVersions;
  const current = last(versions);
  const [draft, setDraft] = useState<Outline | undefined>(current);
  const [viewing, setViewing] = useState<number | null>(null);
  useEffect(() => setDraft(current), [current]);

  if (!current || !draft) return <div className="view"><Empty>Build a story outline in “Sources” first (process 1).</Empty></div>;

  const dirty = JSON.stringify(draft) !== JSON.stringify(current);
  const valid = OutlineSchema.safeParse(draft);
  const setSection = (i: number, patch: Partial<OutlineSection>) => setDraft({ ...draft, sections: draft.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: number) => {
    const s = [...draft.sections];
    const [x] = s.splice(i, 1);
    s.splice(Math.max(0, Math.min(s.length, i + d)), 0, x);
    setDraft({ ...draft, sections: s });
  };
  const nextId = () => `s${Math.max(0, ...draft.sections.map((s) => Number(s.id.slice(1)) || 0)) + 1}`;
  const shown = viewing !== null ? versions[viewing] : null;

  return (
    <div className="view">
      <div className="cols wide-left">
        <Panel title="Story outline" rep={`r7_${versions.length}${dirty ? " → editing" : ""}`} actions={<>
          <button disabled={!dirty} onClick={() => setDraft(current)}>Discard edits</button>
          <button className="primary" disabled={!dirty || !valid.success} onClick={() => update({ outlineVersions: [...versions, draft] })}>Save as r7_{versions.length + 1}</button>
        </>}>
          {!valid.success && <div className="error">Outline needs a title and every section needs a heading and text.</div>}
          <label className="field">Title<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
          <label className="field">Summary<textarea rows={2} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></label>
          {draft.sections.map((s, i) => (
            <div key={s.id} className="section-card">
              <div className="row">
                <code>{s.id}</code>
                <select value={s.role} onChange={(e) => setSection(i, { role: e.target.value as OutlineSection["role"] })}>
                  {NARRATIVE_ROLES.filter((r) => r !== "omit").map((r) => <option key={r}>{r}</option>)}
                </select>
                <input className="grow" value={s.heading} onChange={(e) => setSection(i, { heading: e.target.value })} />
                <button className="ghost" onClick={() => move(i, -1)}>↑</button>
                <button className="ghost" onClick={() => move(i, 1)}>↓</button>
                <button className="ghost" onClick={() => setDraft({ ...draft, sections: draft.sections.filter((_, j) => j !== i) })}>✕</button>
              </div>
              <textarea rows={3} value={s.text} onChange={(e) => setSection(i, { text: e.target.value })} />
              <label className="field small">Data need<input value={s.dataNeed} onChange={(e) => setSection(i, { dataNeed: e.target.value })} /></label>
            </div>
          ))}
          <button onClick={() => setDraft({ ...draft, sections: [...draft.sections, { id: nextId(), role: "insight", heading: "New section", text: "…", dataNeed: "" }] })}>+ Add section</button>
        </Panel>
        <Panel title="Versions" rep="r7_*">
          <ol className="versions">
            {versions.map((v, i) => (
              <li key={i} className={viewing === i ? "active" : ""}>
                <button className="link" onClick={() => setViewing(viewing === i ? null : i)}>r7_{i + 1}: {v.title}</button>
                {i < versions.length - 1 && <button className="ghost" onClick={() => update({ outlineVersions: [...versions, v] })}>restore</button>}
              </li>
            ))}
          </ol>
          {shown && (
            <div className="readonly">
              <h4>{shown.title}</h4>
              <p><em>{shown.summary}</em></p>
              {shown.sections.map((s) => <p key={s.id}><span className={`chip role-${s.role}`}>{s.role}</span> <b>{s.heading}</b> — {s.text}</p>)}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
