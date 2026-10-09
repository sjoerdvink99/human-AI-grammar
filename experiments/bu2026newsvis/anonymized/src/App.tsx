import { useState } from "react";
import { useProject } from "./store";
import { SourceView } from "./views/SourceView";
import { OutlineView } from "./views/OutlineView";
import { StoryView } from "./views/StoryView";
import { DataView } from "./views/DataView";
import { ChartView } from "./views/ChartView";
import { AnimateView } from "./views/AnimateView";
import { ComposeView } from "./views/ComposeView";

const TABS = [
  { key: "sources", label: "1 · Sources", procs: "P1" },
  { key: "outline", label: "2 · Outline", procs: "P2" },
  { key: "story", label: "3 · Script & images", procs: "P3 P4" },
  { key: "data", label: "4 · Data", procs: "P5 P6" },
  { key: "chart", label: "5 · Chart", procs: "P7 P8" },
  { key: "animate", label: "6 · Animate", procs: "P9 P10" },
  { key: "compose", label: "7 · Compose video", procs: "P11 P12 P13" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export function App() {
  const { project, loaded, reset } = useProject();
  const [tab, setTab] = useState<Tab>("sources");
  const done: Record<Tab, boolean> = {
    sources: project.outlineVersions.length > 0,
    outline: project.outlineVersions.length > 1,
    story: project.illustrations.length > 0,
    data: project.tableVersions.length > 0,
    chart: project.chartSvgVersions.length > 0,
    animate: project.animatedVersions.length > 0,
    compose: !!project.video,
  };
  if (!loaded) return <div className="loading">Loading project…</div>;
  return (
    <div className="app">
      <header className="top">
        <h1>System X <small>documents → illustrated, narrated data video</small></h1>
        <button className="ghost" onClick={() => confirm("Start a new project? The current one is overwritten.") && reset()}>New project</button>
      </header>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={`${tab === t.key ? "active" : ""} ${done[t.key] ? "done" : ""}`} onClick={() => setTab(t.key)}>
            {t.label} <small>{t.procs}</small>
          </button>
        ))}
      </nav>
      <main>
        {tab === "sources" && <SourceView onDone={() => setTab("outline")} />}
        {tab === "outline" && <OutlineView />}
        {tab === "story" && <StoryView />}
        {tab === "data" && <DataView />}
        {tab === "chart" && <ChartView />}
        {tab === "animate" && <AnimateView />}
        {tab === "compose" && <ComposeView />}
      </main>
    </div>
  );
}
