import { useEffect, useRef, useState } from "react";
import type { Project } from "../shared/types";
import { getJson, post, putJson } from "./api";
import { StoryEditor } from "./components/StoryEditor";
import { WritingAssistant } from "./components/WritingAssistant";
import { Storyboard } from "./components/Storyboard";
import { Studio } from "./components/Studio";
import { ArtDirectionEditor } from "./components/ArtDirection";

type Tab = "storyboard" | "studio" | "art";

export type UpdateProject = (fn: (p: Project) => Project) => void;

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState<Tab>("storyboard");
  const [studioSceneId, setStudioSceneId] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    getJson<Project>("/api/project").then(setProject);
  }, []);

  // Debounced autosave of the whole project.
  useEffect(() => {
    if (!project) return;
    setSaved(false);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => putJson("/api/project", project).then(() => setSaved(true)), 600);
  }, [project]);

  if (!project) return <div className="loading">Loading project…</div>;

  const update: UpdateProject = (fn) => setProject((p) => (p ? fn(p) : p));

  const openInStudio = (sceneId: string) => {
    setStudioSceneId(sceneId);
    setTab("studio");
  };

  const reset = async () => {
    if (!confirm("Replace the project with the demo story? All work is lost.")) return;
    setProject(await post<Project>("/api/project/reset", {}));
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>Story Illustration Studio</h1>
        <nav className="tabs">
          <button className={tab === "storyboard" ? "active" : ""} onClick={() => setTab("storyboard")}>
            Storyboard
          </button>
          <button className={tab === "studio" ? "active" : ""} onClick={() => setTab("studio")}>
            Illustration studio
          </button>
          <button className={tab === "art" ? "active" : ""} onClick={() => setTab("art")}>
            Art direction
          </button>
        </nav>
        <span className="save-state">{saved ? "Saved" : "Saving…"}</span>
        <button className="ghost" onClick={reset}>
          Reset demo
        </button>
      </header>
      <main className="layout">
        <aside className="left">
          <StoryEditor story={project.story} onChange={(story) => update((p) => ({ ...p, story }))} />
          <WritingAssistant story={project.story} />
        </aside>
        <section className="right">
          {tab === "storyboard" && <Storyboard project={project} update={update} onOpenInStudio={openInStudio} />}
          {tab === "studio" && (
            <Studio project={project} update={update} sceneId={studioSceneId} setSceneId={setStudioSceneId} />
          )}
          {tab === "art" && (
            <ArtDirectionEditor value={project.artDirection} onChange={(artDirection) => update((p) => ({ ...p, artDirection }))} />
          )}
        </section>
      </main>
    </div>
  );
}
