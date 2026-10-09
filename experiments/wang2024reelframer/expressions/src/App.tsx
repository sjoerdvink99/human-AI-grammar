import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { EMPTY, load, save, type Project } from "./state";
import { ArticleStep } from "./process1/ArticleStep";
import { PremiseStep } from "./process1/PremiseStep";
import { ScriptStep } from "./process1/ScriptStep";
import { VisualsStep } from "./process2/VisualsStep";
import { StoryboardStep } from "./process3/StoryboardStep";

export type SetProject = Dispatch<SetStateAction<Project>>;

type Tab = "story" | "script" | "visuals" | "storyboard";

export function App() {
  const [p, setP] = useState<Project>(load);
  const [tab, setTab] = useState<Tab>("story");
  useEffect(() => save(p), [p]);

  const tabs: { id: Tab; label: string; enabled: boolean; done: boolean }[] = [
    { id: "story", label: "1 · Article & premise", enabled: true, done: !!p.premise_2 },
    { id: "script", label: "2 · Script", enabled: !!p.premise_2, done: !!p.matched_spans_2 },
    { id: "visuals", label: "3 · Visuals", enabled: !!p.script_2, done: !!p.character_images_2 },
    { id: "storyboard", label: "4 · Storyboard", enabled: !!p.character_images_2, done: !!p.storyboard_1 },
  ];

  return (
    <div className="app">
      <header className="top">
        <h1>
          System X <span className="muted">news → video storyboard</span>
        </h1>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? "active" : ""} ${t.done ? "done" : ""}`}
              disabled={!t.enabled}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.done && " ✓"}
            </button>
          ))}
        </nav>
        <button
          className="link"
          onClick={() => {
            if (confirm("Start a new project? The current one will be discarded.")) {
              setP(EMPTY);
              setTab("story");
            }
          }}
        >
          New project
        </button>
      </header>
      <main>
        {tab === "story" && (
          <>
            <ArticleStep p={p} set={setP} />
            {p.premise_1 && <PremiseStep p={p} set={setP} onDone={() => setTab("script")} />}
          </>
        )}
        {tab === "script" && <ScriptStep p={p} set={setP} onNext={() => setTab("visuals")} />}
        {tab === "visuals" && <VisualsStep p={p} set={setP} onNext={() => setTab("storyboard")} />}
        {tab === "storyboard" && <StoryboardStep p={p} set={setP} />}
      </main>
    </div>
  );
}
