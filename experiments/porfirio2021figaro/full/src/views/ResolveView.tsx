// Process 3 — Resolve Speech Ambiguities.
// [tool_1 select] undefined utterances → [human assign] category (existing or new) → [tool_1 modify] scene_recordings_2.
import { useState } from "react";
import { UNKNOWN, type Project, type SpeechCategory, type SpeechLabel } from "../../shared/types.ts";
import { selectUndefinedUtterances } from "../tools/recording.ts";

interface Props {
  project: Project;
  audio: Map<string, string>;
  onResolve: (sceneId: string, labels: SpeechLabel[], newCategories: SpeechCategory[]) => void;
}

const NEW = "__new__";

export function ResolveView({ project, audio, onResolve }: Props) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [newCat, setNewCat] = useState<Record<string, { name: string; description: string }>>({});

  const pending = project.scenes
    .map((s) => {
      const cap = project.captures[s.id];
      const ids = cap ? selectUndefinedUtterances(cap.speechLabels) : [];
      return { scene: s, cap, ids };
    })
    .filter((x) => x.ids.length > 0);

  if (project.scenes.length === 0) return <div className="view"><p className="empty">Record a scene first (step 2).</p></div>;

  const catNames = new Set(project.categories.map((c) => c.name));
  const normalize = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

  const apply = (sceneId: string, ids: string[]) => {
    const cap = project.captures[sceneId];
    const created: SpeechCategory[] = [];
    const labels: SpeechLabel[] = [];
    for (const id of ids) {
      const old = cap.speechLabels.find((l) => l.utteranceId === id)!;
      let cat = choice[id] ?? (old.category !== UNKNOWN ? old.category : "");
      if (cat === NEW) {
        const n = normalize(newCat[id]?.name ?? "");
        if (!n) continue;
        if (!catNames.has(n) && !created.some((c) => c.name === n)) created.push({ name: n, description: newCat[id]?.description?.trim() || n.replace(/_/g, " ") });
        cat = n;
      }
      if (!cat) continue;
      labels.push({ ...old, category: cat, needsReview: false, source: "human", confidence: 1 });
    }
    if (labels.length) onResolve(sceneId, labels, created);
  };

  return (
    <div className="view">
      <h2>3 · Resolve speech ambiguities</h2>
      <p className="hint">
        The intent classifier could not recognise these lines or was unsure. Assign an existing category, or define a new one.
        Lines spoken by the robot keep their exact text as robot speech; their category is for reference.
      </p>
      {pending.length === 0 && <p className="ok">✓ All speech in all {project.scenes.length} scene(s) is labelled. Continue to synthesis.</p>}
      {pending.map(({ scene, cap, ids }) => (
        <div className="card" key={scene.id}>
          <h3>{scene.name} <span className="hint">v{scene.version}</span></h3>
          <table className="table">
            <thead><tr><th>speaker</th><th>transcript</th><th>classifier</th><th>assign category</th></tr></thead>
            <tbody>
              {ids.map((id) => {
                const tr = cap.transcripts.find((t) => t.utteranceId === id);
                const lab = cap.speechLabels.find((l) => l.utteranceId === id)!;
                const value = choice[id] ?? (lab.category !== UNKNOWN ? lab.category : "");
                return (
                  <tr key={id}>
                    <td><span className={`dot ${tr?.speaker}`} />{tr?.speaker}</td>
                    <td>
                      “{tr?.text || <em>no transcript</em>}”
                      {audio.get(id) && <audio controls src={audio.get(id)} className="mini-audio" />}
                    </td>
                    <td>
                      <span className={`tag ${lab.category === UNKNOWN ? "warn" : ""}`}>{lab.category}</span>{" "}
                      <span className="hint">{Math.round(lab.confidence * 100)}%{lab.rationale ? ` · ${lab.rationale}` : ""}</span>
                    </td>
                    <td>
                      <select value={value} onChange={(e) => setChoice({ ...choice, [id]: e.target.value })}>
                        <option value="">— choose —</option>
                        {project.categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        <option value={NEW}>＋ new category…</option>
                      </select>
                      {value === NEW && (
                        <div className="new-cat">
                          <input placeholder="name, e.g. ask_directions" value={newCat[id]?.name ?? ""} onChange={(e) => setNewCat({ ...newCat, [id]: { ...newCat[id], name: e.target.value } })} />
                          <input placeholder="what it means / examples" value={newCat[id]?.description ?? ""} onChange={(e) => setNewCat({ ...newCat, [id]: { ...newCat[id], description: e.target.value } })} />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button className="primary" onClick={() => apply(scene.id, ids)}>Apply labels to scene</button>
        </div>
      ))}
      <h3>Speech categories</h3>
      <ul className="cats">
        {project.categories.map((c) => <li key={c.name}><code>{c.name}</code> <span className="hint">{c.description}</span></li>)}
      </ul>
    </div>
  );
}
