import { useCallback, useEffect, useMemo, useState } from "react";
import type { Project } from "../../shared/types.ts";
import { api } from "./api.ts";
import SetupPanel from "./components/SetupPanel.tsx";
import ImageGrid, { type Filter } from "./components/ImageGrid.tsx";
import LabelBar from "./components/LabelBar.tsx";
import RulesPanel from "./components/RulesPanel.tsx";
import RuleEditor from "./components/RuleEditor.tsx";
import RoundsPanel from "./components/RoundsPanel.tsx";
import AttributesPanel from "./components/AttributesPanel.tsx";

type Tab = "rules" | "edit" | "rounds" | "attributes";

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set()); // r8 / r14
  const [filter, setFilter] = useState<Filter>("all");
  const [tab, setTab] = useState<Tab>("rules");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(true);

  const run = useCallback(async (fn: () => Promise<Project>) => {
    setBusy(true);
    setError(null);
    try {
      setProject(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    api.project().then(setProject, (e) => setError(String(e)));
  }, []);

  const extracting = project?.extraction.phase === "schema" || project?.extraction.phase === "records";
  useEffect(() => {
    if (!extracting) return;
    const t = setInterval(() => api.project().then(setProject), 1500);
    return () => clearInterval(t);
  }, [extracting]);

  useEffect(() => {
    if (project?.extraction.phase === "done" && project.records.length) setSetupOpen(false);
  }, [project?.extraction.phase, project?.records.length]);

  const round = project && project.currentRound >= 0 ? project.rounds[project.currentRound] : null;
  const ready = !!project && project.records.length > 0 && !extracting;

  const assign = (label: string | null) => {
    if (!selection.size) return;
    run(() => api.assign([...selection], label)).then(() => setSelection(new Set()));
  };

  const colors = useMemo(() => labelColors(project?.labels.vocabulary ?? []), [project?.labels.vocabulary]);

  if (!project) return <div className="loading">Loading…</div>;

  const step = !ready ? 1 : round?.origin === "edited" ? 4 : project.rounds.length > 1 ? 3 : 2;

  return (
    <div className="app">
      <header className="topbar">
        <h1>Rule Labeling Workbench</h1>
        <ol className="steps">
          {["Specify & extract", "Label & learn", "Review suggestions", "Edit rules"].map((s, i) => (
            <li key={s} className={step === i + 1 ? "active" : step > i + 1 ? "past" : ""}>
              <span>{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
        <div className="spacer" />
        {busy && <span className="spinner" aria-label="working" />}
        <button onClick={() => setSetupOpen((o) => !o)}>{setupOpen ? "Hide setup" : "Setup"}</button>
        <button onClick={() => confirm("Replace the current project with the demo dataset?") && run(api.demo)}>Load demo</button>
        <button className="danger" onClick={() => confirm("Delete all images and work?") && run(api.reset)}>
          Reset
        </button>
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}
      <main className={setupOpen ? "layout with-setup" : "layout"}>
        {setupOpen && <SetupPanel project={project} run={run} extracting={extracting} colors={colors} />}
        <section className="center">
          <LabelBar
            vocabulary={project.labels.vocabulary}
            colors={colors}
            selected={selection.size}
            enabled={ready}
            onAssign={assign}
            onClear={() => setSelection(new Set())}
            filter={filter}
            setFilter={setFilter}
            suggestionCount={round?.suggestions?.length ?? 0}
          />
          <ImageGrid
            project={project}
            round={round}
            selection={selection}
            setSelection={setSelection}
            filter={filter}
            colors={colors}
          />
        </section>
        <aside className="inspector">
          <nav className="tabs">
            {(
              [
                ["rules", "Rules"],
                ["edit", "Edit rules"],
                ["rounds", `Rounds (${project.rounds.length})`],
                ["attributes", "Attributes"],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </nav>
          {tab === "rules" && <RulesPanel project={project} round={round} colors={colors} onSelect={setSelection} />}
          {tab === "edit" && <RuleEditor project={project} round={round} run={run} onApplied={() => setTab("rules")} />}
          {tab === "rounds" && <RoundsPanel project={project} run={run} />}
          {tab === "attributes" && <AttributesPanel project={project} selection={selection} />}
        </aside>
      </main>
    </div>
  );
}

const PALETTE = ["#d1495b", "#2e86ab", "#7a9e3b", "#edae49", "#8d5ba6", "#00798c", "#c06c32", "#6b6b6b", "#b5527f"];
export function labelColors(vocab: string[]): Record<string, string> {
  return Object.fromEntries(vocab.map((v, i) => [v, PALETTE[i % PALETTE.length]]));
}
