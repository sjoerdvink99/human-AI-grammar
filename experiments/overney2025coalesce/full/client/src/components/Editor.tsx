// Main view: owns the questionnaire artifact and its versions, plus shared selection state.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, saveProject } from "../api";
import { useAsync } from "../useAsync";
import { QuestionnaireEditor } from "./QuestionnaireEditor";
import { AssistPanel, type AssistRequest } from "./AssistPanel";
import { TopicsPanel } from "./TopicsPanel";
import { ContextView } from "./ContextView";
import { totalSeconds, type CellRef, type Project, type Questionnaire } from "../../../shared/schemas";

export type EditorApi = {
  project: Project;
  questionnaire: Questionnaire;
  /** questionnaire_n -> questionnaire_n+1. coalesceKey merges rapid edits (typing) into one version. */
  commit: (q: Questionnaire, coalesceKey?: string) => void;
  update: (fn: (p: Project) => Project) => void;
};

export function Editor({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [tab, setTab] = useState<"assist" | "topics" | "context">("assist");
  const [selected, setSelected] = useState<CellRef | null>(null);
  const [assistMode, setAssistMode] = useState<AssistRequest | null>(null);
  const [highlight, setHighlight] = useState<Set<string>>(new Set());
  const lastCoalesce = useRef<{ key: string; at: number } | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    api<Project>(`/api/projects/${projectId}`).then(setProject, (e) => setLoadError(e.message));
  }, [projectId]);

  // bring the selected question into view (e.g. when revealed from the Topics panel)
  useEffect(() => {
    if (selected) document.querySelector(`[data-cell="${selected.cellId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  // debounced autosave
  useEffect(() => {
    if (!project || !dirty.current) return;
    setSaveState("saving");
    const t = setTimeout(() => {
      dirty.current = false;
      saveProject(project).then(
        () => setSaveState("saved"),
        () => setSaveState("error")
      );
    }, 700);
    return () => clearTimeout(t);
  }, [project]);

  const update = useCallback((fn: (p: Project) => Project) => {
    dirty.current = true;
    setProject((p) => (p ? fn(p) : p));
  }, []);

  const commit = useCallback(
    (q: Questionnaire, coalesceKey?: string) => {
      const now = Date.now();
      const merge =
        coalesceKey && lastCoalesce.current?.key === coalesceKey && now - lastCoalesce.current.at < 2000;
      lastCoalesce.current = coalesceKey ? { key: coalesceKey, at: now } : null;
      update((p) => ({
        ...p,
        questionnaireHistory: merge ? [...p.questionnaireHistory.slice(0, -1), q] : [...p.questionnaireHistory, q].slice(-50),
      }));
    },
    [update]
  );

  const regenerate = useAsync((p: Project) => api<{ questionnaire: Questionnaire }>("/api/ai/questionnaire", { project_context: p.project_context }));

  if (loadError) return <main className="page"><p className="error">{loadError}</p></main>;
  if (!project) return <main className="page"><p className="muted">Loading project…</p></main>;

  const questionnaire = project.questionnaireHistory[project.questionnaireHistory.length - 1];
  const ed: EditorApi = { project, questionnaire, commit, update };
  const minutes = Math.round(totalSeconds(questionnaire) / 6) / 10;
  const target = project.project_context.targetMinutes;

  return (
    <div className="editor">
      <div className="editor-bar">
        <div>
          <span className="pill">{project.project_context.guideType}</span>{" "}
          <span className={"pill " + (minutes > target * 1.15 ? "warn" : "")} title="Sum of all time estimates vs. target length">
            ⏱ {minutes} / {target} min
          </span>
        </div>
        <div className="row gap-s">
          <span className="muted small">{saveState === "saving" ? "Saving…" : saveState === "error" ? "Save failed" : "All changes saved"}</span>
          <button
            className="ghost small"
            disabled={project.questionnaireHistory.length < 2}
            onClick={() => update((p) => ({ ...p, questionnaireHistory: p.questionnaireHistory.slice(0, -1) }))}
            title="Revert to the previous questionnaire version"
          >
            ↶ Undo ({project.questionnaireHistory.length - 1})
          </button>
          <button
            className="ghost small"
            disabled={regenerate.loading}
            onClick={async () => {
              if (!confirm("Generate a fresh draft from the project context? Your current version stays available via Undo.")) return;
              const out = await regenerate.run(project);
              if (out) commit(out.questionnaire);
            }}
          >
            {regenerate.loading ? "Regenerating…" : "↻ Regenerate draft"}
          </button>
        </div>
      </div>
      {regenerate.error && <p className="error">{regenerate.error}</p>}
      <div className="editor-body">
        <div className="doc-pane">
          <QuestionnaireEditor
            ed={ed}
            selected={selected}
            highlight={highlight}
            onSelect={setSelected}
            onAssist={(ref, mode) => {
              setSelected(ref);
              setTab("assist");
              setAssistMode({ mode, nonce: Date.now(), cellId: ref.cellId });
            }}
          />
        </div>
        <aside className="side-pane">
          <div className="tabs">
            <button className={tab === "assist" ? "on" : ""} onClick={() => setTab("assist")}>Question assist</button>
            <button className={tab === "topics" ? "on" : ""} onClick={() => setTab("topics")}>Topics</button>
            <button className={tab === "context" ? "on" : ""} onClick={() => setTab("context")}>Context</button>
          </div>
          <div className="side-content">
            {/* panels stay mounted so in-progress results survive tab switches */}
            <div hidden={tab !== "assist"}>
              <AssistPanel ed={ed} target={selected} request={assistMode} />
            </div>
            <div hidden={tab !== "topics"}>
              <TopicsPanel ed={ed} onHighlight={setHighlight} onReveal={(ref) => setSelected(ref)} />
            </div>
            <div hidden={tab !== "context"}>
              <ContextView ctx={project.project_context} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
