import { useEffect, useRef, useState } from "react";
import { DEFAULT_CATEGORIES, type Project } from "../shared/types.ts";
import { loadProject, saveProject } from "./api.ts";
import { projectLayout, layoutHash } from "./tools/projection.ts";
import { applySpeechLabels, selectUndefinedUtterances } from "./tools/recording.ts";
import { EnvironmentView } from "./views/EnvironmentView.tsx";
import { DemonstrateView } from "./views/DemonstrateView.tsx";
import { ResolveView } from "./views/ResolveView.tsx";
import { SynthesizeView } from "./views/SynthesizeView.tsx";
import { DeployView } from "./views/DeployView.tsx";

const emptyProject = (): Project => ({
  layout: { width: 900, height: 560, items: [] },
  projectedLayout: null,
  categories: DEFAULT_CATEGORIES,
  scenes: [],
  captures: {},
  traces: [],
  program: null,
  compiled: null,
});

const TABS = ["Environment", "Demonstrate", "Resolve speech", "Synthesize", "Deploy"] as const;

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState(0);
  const [saved, setSaved] = useState(true);
  // utterance audio lives in browser memory only (object URLs)
  const audio = useRef(new Map<string, string>());

  useEffect(() => {
    loadProject().then((p) => setProject(p ?? emptyProject())).catch(() => setProject(emptyProject()));
  }, []);
  useEffect(() => {
    if (!project) return;
    setSaved(false);
    const h = setTimeout(() => saveProject(project).then(() => setSaved(true)), 600);
    return () => clearTimeout(h);
  }, [project]);

  if (!project) return <div className="loading">Loading…</div>;
  const update = (f: (p: Project) => Project) => setProject((p) => (p ? f(p) : p));

  const flagged = project.scenes.reduce((n, s) => n + (project.captures[s.id] ? selectUndefinedUtterances(project.captures[s.id].speechLabels).length : 0), 0);
  const done = [
    !!project.projectedLayout && project.projectedLayout.layoutHash === layoutHash(project.layout),
    project.scenes.length > 0,
    project.scenes.length > 0 && flagged === 0,
    !!project.program,
    !!project.compiled,
  ];

  return (
    <div className="app">
      <header>
        <h1>System X <span>· author robot interactions by demonstration</span></h1>
        <nav>
          {TABS.map((t, i) => (
            <button key={t} className={`tab ${tab === i ? "on" : ""} ${done[i] ? "done" : ""}`} onClick={() => setTab(i)}>
              <span className="num">{done[i] ? "✓" : i + 1}</span> {t}
              {i === 2 && flagged > 0 && <span className="count">{flagged}</span>}
            </button>
          ))}
        </nav>
        <div className="save-state">
          {saved ? "saved" : "saving…"}
          <button className="ghost" onClick={() => { if (confirm("Start a new project? This clears everything.")) setProject(emptyProject()); }}>New project</button>
        </div>
      </header>
      <main>
        {tab === 0 && (
          <EnvironmentView
            layout={project.layout}
            setLayout={(layout) => update((p) => ({ ...p, layout }))}
            projected={project.projectedLayout}
            onProject={() => update((p) => ({ ...p, projectedLayout: projectLayout(p.layout) }))}
          />
        )}
        {tab === 1 && (
          <DemonstrateView
            layout={project.layout}
            projected={project.projectedLayout}
            categories={project.categories}
            scenes={project.scenes}
            audio={audio.current}
            onRecorded={(scene, capture) => {
              capture.utterances.forEach((u) => u.audioUrl && audio.current.set(u.id, u.audioUrl));
              const utterances = capture.utterances.map(({ audioUrl: _a, ...u }) => u);
              update((p) => ({ ...p, scenes: [...p.scenes, scene], captures: { ...p.captures, [scene.id]: { ...capture, utterances } } }));
            }}
            onDelete={(id) =>
              update((p) => {
                const captures = { ...p.captures };
                delete captures[id];
                return { ...p, scenes: p.scenes.filter((s) => s.id !== id), captures };
              })
            }
            goResolve={() => setTab(2)}
          />
        )}
        {tab === 2 && (
          <ResolveView
            project={project}
            audio={audio.current}
            onResolve={(sceneId, labels, newCategories) =>
              update((p) => {
                const cap = p.captures[sceneId];
                const byId = new Map(labels.map((l) => [l.utteranceId, l]));
                return {
                  ...p,
                  categories: [...p.categories, ...newCategories],
                  // [tool_1 modify]: scene_recordings_1 → scene_recordings_2
                  scenes: p.scenes.map((s) => (s.id === sceneId ? applySpeechLabels(s, labels) : s)),
                  captures: { ...p.captures, [sceneId]: { ...cap, speechLabels: cap.speechLabels.map((l) => byId.get(l.utteranceId) ?? l) } },
                };
              })
            }
          />
        )}
        {tab === 3 && (
          <SynthesizeView
            project={project}
            onSynthesized={(traces, program) => update((p) => ({ ...p, traces, program }))}
            goResolve={() => setTab(2)}
            goDeploy={() => setTab(4)}
          />
        )}
        {tab === 4 && <DeployView project={project} onCompiled={(compiled) => update((p) => ({ ...p, compiled }))} />}
      </main>
    </div>
  );
}
