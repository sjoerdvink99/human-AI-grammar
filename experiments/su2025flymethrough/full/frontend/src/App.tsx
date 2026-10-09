import { useCallback, useEffect, useState } from "react";
import { api, MeshData, Project } from "./api";
import AnnotateView from "./AnnotateView";
import LocalizeView from "./LocalizeView";
import ReconstructView from "./ReconstructView";
import ReviewView from "./ReviewView";

type Tab = "reconstruct" | "annotate" | "localize" | "review";
const TABS: { key: Tab; label: string }[] = [
  { key: "reconstruct", label: "1 Reconstruct" },
  { key: "annotate", label: "2 Annotate & refine" },
  { key: "localize", label: "3 Localize" },
  { key: "review", label: "4 Review map" },
];

export default function App() {
  const [projects, setProjects] = useState<{ id: string; name: string; frames: number; facilities: number }[]>([]);
  const [pid, setPid] = useState<string | null>(() => new URLSearchParams(location.search).get("p"));
  const [project, setProject] = useState<Project | null>(null);
  const [mesh, setMesh] = useState<MeshData | null>(null);
  const [presets, setPresets] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("reconstruct");

  useEffect(() => {
    api.list().then(setProjects);
    api.presets().then(setPresets);
  }, []);

  const refresh = useCallback(async (p?: Project) => {
    if (p) setProject(p);
    else if (pid) setProject(await api.get(pid));
  }, [pid]);

  useEffect(() => {
    setProject(null);
    setMesh(null);
    if (!pid) return;
    const u = new URL(location.href);
    u.searchParams.set("p", pid);
    history.replaceState(null, "", u);
    refresh();
  }, [pid, refresh]);

  // poll while a background job (reconstruction or localization) is running
  const running = !!project?.job?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => refresh(), 1500);
    return () => clearInterval(t);
  }, [running, refresh]);

  const hasRec = !!project?.reconstruction;
  useEffect(() => {
    if (pid && hasRec) api.mesh(pid).then(setMesh).catch(() => setMesh(null));
  }, [pid, hasRec]);

  const first = project?.camera_poses ? Object.values(project.camera_poses)[0] : undefined;
  const aspect = first ? first.w / first.h : 16 / 9;
  const ready = !!project && project.video_frames.length > 0;

  return (
    <div className="app">
      <header>
        <div className="brand">System X <span className="muted">drone indoor facility mapping</span></div>
        <select value={pid ?? ""} onChange={(e) => { setPid(e.target.value || null); setTab("reconstruct"); }}>
          <option value="">— new space —</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.frames} frames, {p.facilities} facilities)</option>
          ))}
        </select>
        <nav>
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}
              disabled={t.key !== "reconstruct" && !ready}>
              {t.label}
            </button>
          ))}
        </nav>
        {running && <span className="busy-badge"><span className="spinner" /> {project?.job?.kind}…</span>}
      </header>
      <main>
        {tab === "reconstruct" && (
          <ReconstructView project={project} mesh={mesh}
            onCreated={(p) => { setProjects((ps) => [{ id: p.id, name: p.name, frames: 0, facilities: 0 }, ...ps]); setPid(p.id); setProject(p); }} />
        )}
        {tab === "annotate" && project && <AnnotateView project={project} presets={presets} onChange={refresh} aspect={aspect} />}
        {tab === "localize" && project && <LocalizeView project={project} onChange={refresh} aspect={aspect} goReview={() => setTab("review")} />}
        {tab === "review" && project && <ReviewView project={project} mesh={mesh} />}
      </main>
    </div>
  );
}
