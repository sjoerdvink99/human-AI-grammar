// Processes 3 & 5: human modify (direct editing) → human specify (lock toggles) → model_1 modify~ (regenerate unlocked),
// looping back to the perspective. Earlier rounds stay in the version history for revert.
import { useState, type ReactNode } from "react";
import type { Cluster, LockedFields, Perspective } from "../../../shared/types.ts";
import { FRAMEWORK_INFO } from "../../../shared/types.ts";
import { regenerateUnlocked } from "../api.ts";
import { useApp, type Mode } from "../state.tsx";
import { MiniDiagram, PALETTE } from "./MiniDiagram.tsx";
import { Busy, ErrorBox } from "./Status.tsx";

function Lock({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button className={`lock ${on ? "on" : ""}`} onClick={onToggle} aria-pressed={on} title={on ? `Unlock ${label}` : `Lock ${label} (keep on regeneration)`}>
      {on ? "🔒" : "🔓"} <span>{label}</span>
    </button>
  );
}

export function PerspectiveEditor({ mode, actions }: { mode: Mode; actions?: ReactNode }) {
  const { state, dispatch } = useApp();
  const v = mode === "topdown" ? state.topdownPerspective : state.bottomupPerspective;
  const locked = mode === "topdown" ? state.topdownLocked : state.bottomupLocked;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  if (!v) return null;
  const p = v.current;

  const edit = (patch: Partial<Perspective>) => dispatch({ type: "editPerspective", mode, perspective: { ...p, ...patch } });
  const editCluster = (id: string, patch: Partial<Cluster>) =>
    edit({ clusters: p.clusters.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const setLocks = (l: LockedFields) => dispatch({ type: "setLocks", mode, locked: l });
  const clusterLock = (id: string) => locked.clusters[id] ?? { theme: false, papers: false };
  const toggleClusterLock = (id: string, field: "theme" | "papers") =>
    setLocks({ ...locked, clusters: { ...locked.clusters, [id]: { ...clusterLock(id), [field]: !clusterLock(id)[field] } } });

  const movePaper = (paperId: string, toCluster: string) =>
    edit({
      clusters: p.clusters.map((c) => ({
        ...c,
        paperIds: c.id === toCluster ? [...c.paperIds.filter((x) => x !== paperId), paperId] : c.paperIds.filter((x) => x !== paperId),
      })),
    });
  const assigned = new Set(p.clusters.flatMap((c) => c.paperIds));
  const unassigned = Object.keys(p.paperTitles).filter((id) => !assigned.has(id));

  const allLocked = locked.contribution && p.clusters.every((c) => clusterLock(c.id).theme && clusterLock(c.id).papers);

  async function regenerate() {
    setBusy(true);
    setError(null);
    try {
      const out = await regenerateUnlocked(p, locked);
      dispatch({ type: "commitRound", mode, edited: p, regenerated: out });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const paperChip = (id: string, clusterId: string | null) => (
    <li key={id} className="paper-chip" draggable onDragStart={(e) => e.dataTransfer.setData("text/paper", id)}>
      <span>{p.paperTitles[id] ?? id}</span>
      <select value={clusterId ?? ""} onChange={(e) => movePaper(id, e.target.value)} aria-label="Move paper to theme">
        {clusterId === null && <option value="">— unassigned —</option>}
        {p.clusters.map((c, i) => (
          <option key={c.id} value={c.id}>
            → {i + 1}. {c.theme.slice(0, 30)}
          </option>
        ))}
      </select>
    </li>
  );

  return (
    <section className="editor">
      <header className="editor-head">
        <div>
          <h3>{mode === "topdown" ? "Your chosen perspective" : "Your bottom-up perspective"}</h3>
          <span className="muted">{FRAMEWORK_INFO[p.framework].label} framework · edit anything, lock what you want to keep, regenerate the rest</span>
        </div>
        <div className="versions" aria-label="Version history">
          {v.history.map((h, i) => (
            <button
              key={i}
              className={`pill ${JSON.stringify(h.perspective) === JSON.stringify(p) ? "on" : ""}`}
              onClick={() => dispatch({ type: "revert", mode, index: i })}
              title={`Revert to v${i + 1} (${h.label})`}
            >
              v{i + 1} <small>{h.label}</small>
            </button>
          ))}
        </div>
      </header>

      <MiniDiagram framework={p.framework} labels={p.clusters.map((c) => c.theme)} height={130} />

      <div className="field">
        <div className="field-head">
          <label htmlFor={`contrib-${mode}`}>Contribution statement</label>
          <Lock on={locked.contribution} label="statement" onToggle={() => setLocks({ ...locked, contribution: !locked.contribution })} />
        </div>
        <textarea id={`contrib-${mode}`} rows={3} value={p.contribution} onChange={(e) => edit({ contribution: e.target.value })} />
      </div>

      <div className={`clusters fw-${p.framework}`}>
        {p.clusters.map((c, i) => (
          <div
            key={c.id}
            className={`cluster ${dragOver === c.id ? "drag" : ""}`}
            style={{ borderColor: PALETTE[i % PALETTE.length] }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(c.id);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => {
              setDragOver(null);
              const id = e.dataTransfer.getData("text/paper");
              if (id) movePaper(id, c.id);
            }}
          >
            <div className="field-head">
              <span className="num" style={{ background: PALETTE[i % PALETTE.length] }}>{i + 1}</span>
              <textarea className="theme" rows={1} value={c.theme} onChange={(e) => editCluster(c.id, { theme: e.target.value })} aria-label="Theme" />
              <Lock on={clusterLock(c.id).theme} label="theme" onToggle={() => toggleClusterLock(c.id, "theme")} />
            </div>
            <textarea rows={2} value={c.description} onChange={(e) => editCluster(c.id, { description: e.target.value })} aria-label="Theme description" />
            <div className="field-head small">
              <span className="muted">{c.paperIds.length} papers</span>
              <Lock on={clusterLock(c.id).papers} label="papers" onToggle={() => toggleClusterLock(c.id, "papers")} />
            </div>
            <ul className="paper-list">{c.paperIds.map((id) => paperChip(id, c.id))}</ul>
          </div>
        ))}
      </div>
      {unassigned.length > 0 && (
        <div className="unassigned">
          <strong>Not assigned to any theme</strong>
          <ul className="paper-list">{unassigned.map((id) => paperChip(id, null))}</ul>
        </div>
      )}

      {error && <ErrorBox error={error} onRetry={regenerate} />}
      <footer className="editor-actions">
        {busy ? (
          <Busy message="Language model is regenerating the unlocked parts…" />
        ) : (
          <button className="primary" onClick={regenerate} disabled={allLocked} title={allLocked ? "Everything is locked" : ""}>
            ↻ Regenerate unlocked parts
          </button>
        )}
        <div className="spacer" />
        {actions}
      </footer>
    </section>
  );
}
