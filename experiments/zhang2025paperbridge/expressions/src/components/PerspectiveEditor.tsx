// Processes 3 & 5: human modify (edit fields) → human specify (locked_fields) → model_1 modify~ → back to the perspective.
import { useEffect, useState } from "react";
import { PERSPECTIVE_FIELDS, type LockedFields, type Paper, type Perspective, type PerspectiveField } from "../../shared/types.ts";
import { post } from "../api.ts";
import type { PerspectiveVersion } from "../project.ts";
import { Status, useStep } from "./common.tsx";

const FIELD_LABEL: Record<PerspectiveField, string> = {
  title: "Title",
  oneLiner: "One-liner",
  narrative: "Narrative",
  themes: "Themes",
  futureDirections: "Future directions",
};
const noLocks = (): LockedFields => ({ title: false, oneLiner: false, narrative: false, themes: false, futureDirections: false });

export default function PerspectiveEditor({
  kind,
  history,
  papers,
  onPush,
}: {
  kind: "topdown" | "bottomup";
  history: PerspectiveVersion[];
  papers: Paper[];
  onPush: (v: PerspectiveVersion) => void;
}) {
  const current = history[history.length - 1].perspective;
  const [draft, setDraft] = useState<Perspective>(current);
  const [locked, setLocked] = useState<LockedFields>(noLocks);
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const { busy, error, run } = useStep();
  const byId = new Map(papers.map((p) => [p.id, p]));

  useEffect(() => {
    setDraft(current);
    setViewIdx(null);
  }, [current]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(current);

  // human modify — editing a field also locks it by default (human specify), the lock can be toggled.
  function edit<K extends PerspectiveField>(field: K, value: Perspective[K]) {
    setDraft((d) => ({ ...d, [field]: value }));
    setLocked((l) => ({ ...l, [field]: true }));
  }

  function saveEdits() {
    onPush({ perspective: draft, origin: "edited", at: Date.now() }); // *_perspective_2
  }

  async function refine() {
    await run("Refining unlocked fields…", async () => {
      if (dirty) saveEdits();
      // model_1 modify~ : (perspective_2 + locked_fields) → perspective_1 (next round)
      const { perspective } = await post<{ perspective: Perspective }>("/api/refine", { perspective: draft, locked, kind });
      onPush({ perspective, origin: "refined", at: Date.now() });
    });
  }

  const viewing = viewIdx !== null ? history[viewIdx].perspective : null;
  const allLocked = PERSPECTIVE_FIELDS.every((f) => locked[f]);

  const LockToggle = ({ f }: { f: PerspectiveField }) => (
    <button
      className={`lock ${locked[f] ? "on" : ""}`}
      title={locked[f] ? "Locked: the model keeps this field" : "Unlocked: the model may rewrite this field"}
      onClick={() => setLocked((l) => ({ ...l, [f]: !l[f] }))}
    >
      {locked[f] ? "🔒 locked" : "🔓 free"}
    </button>
  );

  return (
    <div className="editor">
      <div className="row between">
        <h3>
          {kind === "topdown" ? "Top-down" : "Bottom-up"} perspective <span className="badge">v{history.length}</span>
          {dirty && <span className="badge warn">unsaved edits</span>}
        </h3>
        <div className="row">
          <button disabled={!dirty || !!busy} onClick={saveEdits}>
            Save edits
          </button>
          <button className="primary" disabled={!!busy || allLocked} onClick={refine} title="Rewrite unlocked fields around the locked ones">
            ✦ Refine unlocked fields
          </button>
        </div>
      </div>
      <p className="muted small">Edit any field directly. Lock what you want to keep; the model rewrites the rest so the whole perspective stays coherent.</p>
      <Status busy={busy} error={error} />

      <fieldset disabled={!!busy} className="fields">
        <div className="field">
          <div className="field-head">
            <label>{FIELD_LABEL.title}</label>
            <LockToggle f="title" />
          </div>
          <input className="title-input" value={draft.title} onChange={(e) => edit("title", e.target.value)} />
        </div>
        <div className="field">
          <div className="field-head">
            <label>{FIELD_LABEL.oneLiner}</label>
            <LockToggle f="oneLiner" />
          </div>
          <textarea rows={2} value={draft.oneLiner} onChange={(e) => edit("oneLiner", e.target.value)} />
        </div>
        <div className="field">
          <div className="field-head">
            <label>{FIELD_LABEL.narrative}</label>
            <LockToggle f="narrative" />
          </div>
          <textarea rows={7} value={draft.narrative} onChange={(e) => edit("narrative", e.target.value)} />
        </div>
        <div className="field">
          <div className="field-head">
            <label>{FIELD_LABEL.themes}</label>
            <LockToggle f="themes" />
          </div>
          <div className="themes-edit">
            {draft.themes.map((t, i) => (
              <div key={i} className="theme-edit">
                <input
                  value={t.name}
                  onChange={(e) => edit("themes", draft.themes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                />
                <textarea
                  rows={2}
                  value={t.description}
                  onChange={(e) => edit("themes", draft.themes.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                />
                <div className="theme-papers">
                  {t.paperIds.map((id) => (
                    <span key={id} className="paper-chip" title={byId.get(id)?.title}>
                      {byId.get(id)?.title.slice(0, 48) ?? id}
                      {(byId.get(id)?.title.length ?? 0) > 48 ? "…" : ""}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="field-head">
            <label>{FIELD_LABEL.futureDirections}</label>
            <LockToggle f="futureDirections" />
          </div>
          {draft.futureDirections.map((f, i) => (
            <div key={i} className="row">
              <input
                value={f}
                onChange={(e) => edit("futureDirections", draft.futureDirections.map((x, j) => (j === i ? e.target.value : x)))}
              />
              <button className="icon" onClick={() => edit("futureDirections", draft.futureDirections.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <button className="ghost small" onClick={() => edit("futureDirections", [...draft.futureDirections, ""])}>
            + direction
          </button>
        </div>
      </fieldset>

      {history.length > 1 && (
        <details className="history">
          <summary>Version history ({history.length})</summary>
          <ol>
            {history.map((v, i) => (
              <li key={i} className={viewIdx === i ? "active" : ""}>
                <button className="ghost small" onClick={() => setViewIdx(viewIdx === i ? null : i)}>
                  v{i + 1} · {v.origin} · {new Date(v.at).toLocaleTimeString()}
                </button>
                {i < history.length - 1 && (
                  <button
                    className="ghost small"
                    onClick={() => onPush({ perspective: v.perspective, origin: "restored", at: Date.now() })}
                  >
                    restore
                  </button>
                )}
              </li>
            ))}
          </ol>
          {viewing && (
            <div className="version-view">
              <strong>{viewing.title}</strong>
              <p>{viewing.oneLiner}</p>
              <p className="muted small">{viewing.narrative}</p>
              <ul>
                {viewing.themes.map((t, i) => (
                  <li key={i}>
                    <strong>{t.name}</strong> — {t.description}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </details>
      )}
    </div>
  );
}
