import { useState } from "react";
import { emptyProject, latest, useProject } from "./project.ts";
import PapersView from "./components/PapersView.tsx";
import TopDownView from "./components/TopDownView.tsx";
import BottomUpView from "./components/BottomUpView.tsx";
import SlidesView from "./components/SlidesView.tsx";
import DeckView from "./components/DeckView.tsx";

type Tab = "papers" | "topdown" | "bottomup" | "slides" | "deck";

export default function App() {
  const [project, setProject] = useProject();
  const [tab, setTab] = useState<Tab>("papers");
  const ready = project.selectionConfirmed && project.selectedPaperIds.length > 0;
  const hasPerspective = !!latest(project.topdown.history) || !!latest(project.bottomup.history);

  const tabs: { id: Tab; label: string; sub: string; enabled: boolean; done: boolean }[] = [
    { id: "papers", label: "1 · Papers", sub: "fetch, tag, select", enabled: true, done: ready },
    { id: "topdown", label: "2a · Top-down", sub: "framework → sparks", enabled: ready, done: !!latest(project.topdown.history) },
    { id: "bottomup", label: "2b · Bottom-up", sub: "group → perspective", enabled: ready, done: !!latest(project.bottomup.history) },
    { id: "slides", label: "3 · Slides", sub: "illustrate & compose", enabled: hasPerspective, done: project.slides.length > 0 },
    { id: "deck", label: "4 · Deck", sub: "choose & export", enabled: project.slides.length > 0, done: false },
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">✦</div>
          <div>
            <div className="brand-name">Perspective Studio</div>
            <div className="brand-sub">from papers to a research story</div>
          </div>
        </div>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`nav-item ${tab === t.id ? "active" : ""} ${t.done ? "done" : ""}`}
              disabled={!t.enabled}
              onClick={() => setTab(t.id)}
            >
              <span className="nav-label">{t.label}</span>
              <span className="nav-sub">{t.sub}</span>
            </button>
          ))}
        </nav>
        {project.intent && (
          <div className="intent-pill" title="intent_1">
            <div className="muted small">Intent</div>
            {project.intent}
          </div>
        )}
        <button
          className="ghost small reset"
          onClick={() => {
            if (confirm("Start a new project? This clears everything.")) {
              setProject(emptyProject());
              setTab("papers");
            }
          }}
        >
          New project
        </button>
      </aside>
      <main className="main">
        {tab === "papers" && <PapersView project={project} setProject={setProject} onDone={() => setTab("topdown")} />}
        {tab === "topdown" && <TopDownView project={project} setProject={setProject} />}
        {tab === "bottomup" && <BottomUpView project={project} setProject={setProject} />}
        {tab === "slides" && <SlidesView project={project} setProject={setProject} />}
        {tab === "deck" && <DeckView project={project} />}
      </main>
    </div>
  );
}
