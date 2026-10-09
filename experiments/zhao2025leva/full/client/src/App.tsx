import type React from "react";
// System X: an LLM assistant added to an existing visual analytics interface (the Hotel Review Explorer).
// Each process of the design is one flow below; names follow the design's identifiers.
import { useCallback, useEffect, useRef, useState } from "react";
import { get, post } from "./api.ts";
import { captureSelectionContext } from "../../shared/selection.ts";
import type {
  Annotation,
  AssessedInsight,
  ComputedInsight,
  FunctionCall,
  History,
  HistoryStep,
  InsightType,
  Review,
  Round,
  Selection,
  SelectionContext,
  Slide,
  SystemSpec,
  TextInsight,
  TourStep,
  ViewId,
} from "../../shared/types.ts";
import { chatId, type ChatItem, type Stage } from "./chat.ts";
import { captureViews } from "./screenshot.ts";
import ScatterView from "./views/ScatterView.tsx";
import BarView from "./views/BarView.tsx";
import TimelineView from "./views/TimelineView.tsx";
import TableView from "./views/TableView.tsx";
import { viewTitle, type ViewProps } from "./views/common.ts";
import ChatPanel from "./components/ChatPanel.tsx";
import { TourOverlay, TourPanel } from "./components/Tour.tsx";
import InteractionStream from "./components/InteractionStream.tsx";
import ReportView, { type ReportState } from "./components/ReportView.tsx";

const VIEWS: ViewId[] = ["scatter", "bar", "timeline", "table"];
const VIEW_COMPONENTS: Record<ViewId, (p: ViewProps) => React.ReactElement> = {
  scatter: ScatterView,
  bar: BarView,
  timeline: TimelineView,
  table: TableView,
};
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const stagesOf = (labels: string[]): Stage[] => labels.map((label) => ({ label, status: "pending" }));

export default function App() {
  // shared state across processes
  const [systemSpec, setSystemSpec] = useState<SystemSpec | null>(null); // system_spec
  const [data, setData] = useState<Review[]>([]); // data
  const [history, setHistory] = useState<History>({ rounds: [] }); // history
  const [task, setTask] = useState<string>(() => localStorage.getItem("task") ?? ""); // task
  const [currentSelection, setCurrentSelection] = useState<Selection | null>(null); // current_selection
  const [annotations, setAnnotations] = useState<Annotation[]>([]); // labels on views_2
  const [highlight, setHighlight] = useState<{ ids: number[]; view: ViewId } | null>(null); // highlighted_views
  const [items, setItems] = useState<ChatItem[]>([]);
  const [mode, setMode] = useState<"direct" | "question">("direct");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const runRef = useRef(0);
  const ctxRef = useRef<SelectionContext | null>(null); // selection_context

  // P1 state
  const [tourSteps, setTourSteps] = useState<TourStep[] | null>(null);
  const [tourLoading, setTourLoading] = useState(false);
  const [tourError, setTourError] = useState<string | null>(null);
  const [tourPanel, setTourPanel] = useState(false);
  const [tourIndex, setTourIndex] = useState<number | null>(null);

  // P5 state
  const [page, setPage] = useState<"analysis" | "report">("analysis");
  const [selectedRound, setSelectedRound] = useState<string | null>(null); // selected_path
  const [report, setReport] = useState<ReportState | null>(null);

  useEffect(() => {
    localStorage.setItem("task", task);
  }, [task]);
  useEffect(() => {
    Promise.all([get<SystemSpec>("/api/spec"), get<Review[]>("/api/data"), get<History>("/api/history")])
      .then(([s, d, h]) => {
        setSystemSpec(s);
        setData(d);
        setHistory(h);
      })
      .catch((e) => setLoadError(String(e.message ?? e)));
  }, []);

  const push = (it: ChatItem) => setItems((xs) => [...xs, it]);
  const update = (id: string, fn: (it: any) => ChatItem) => setItems((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));
  const setStage = (id: string, k: number, status: Stage["status"]) =>
    update(id, (it) => ({ ...it, stages: it.stages.map((s: Stage, i: number) => (i === k ? { ...s, status } : s)) }));
  const isStale = (runId: number) => runRef.current !== runId;

  /** Run a list of async stages, updating a progress item. Returns false if superseded or failed. */
  async function runStages(runId: number, progressId: string, stages: (() => Promise<void>)[], retry: () => void): Promise<boolean> {
    for (let k = 0; k < stages.length; k++) {
      if (isStale(runId)) return false;
      setStage(progressId, k, "running");
      try {
        await stages[k]();
      } catch (e) {
        setStage(progressId, k, "error");
        if (!isStale(runId)) push({ id: chatId(), kind: "error", text: (e as Error).message, retry });
        return false;
      }
      if (isStale(runId)) return false;
      setStage(progressId, k, "done");
    }
    return true;
  }

  /** closing [tool_1 execute] of P2/P3: annotate views, capture screenshots, save the step into history. */
  async function annotateAndSave(
    anns: Annotation[],
    step: Omit<HistoryStep, "id" | "time" | "screenshots" | "task">,
  ) {
    setAnnotations(anns);
    await nextFrame();
    const screenshots = captureViews(anns.map((a) => a.view));
    await post<HistoryStep>("/api/history/step", { task, step: { ...step, task, screenshots } });
    setHistory(await get<History>("/api/history"));
  }

  // ───────── Process 2: direct insight recommendation ─────────
  async function runDirect(runId: number, sel: Selection, ctx: SelectionContext) {
    const pid = chatId();
    push({
      id: pid,
      kind: "progress",
      runId,
      stages: stagesOf([
        "model select → analytical functions",
        "tool_2 execute → computed insights",
        "model evaluate → assessed insights",
        "tool_1 execute → annotate views & save step",
      ]),
    });
    let calls: FunctionCall[] = [];
    let computed: ComputedInsight[] = [];
    let assessed: AssessedInsight[] = [];
    await runStages(
      runId,
      pid,
      [
        async () => void (calls = await post<FunctionCall[]>("/api/direct/select", { task, context: ctx })),
        async () => void (computed = await post<ComputedInsight[]>("/api/direct/compute", { calls, ids: sel.ids })),
        async () => {
          assessed = await post<AssessedInsight[]>("/api/direct/assess", { task, context: ctx, insights: computed });
          if (!isStale(runId)) push({ id: chatId(), kind: "assessed", calls, insights: assessed });
        },
        async () => {
          const top = assessed.filter((a) => a.score >= 0.3).slice(0, 3);
          const anns: Annotation[] = top.map((a) => ({ id: a.id, view: a.view, text: a.explanation, ids: a.ids, source: "direct" }));
          await annotateAndSave(anns, {
            mode: "direct",
            selection: ctx.selection,
            insights: top.map((a) => ({ text: a.explanation, detail: a.description, ids: a.ids, view: a.view })),
          });
        },
      ],
      () => onSelect(sel),
    );
  }

  // ───────── Process 3: question-led exploration ─────────
  async function runQuestion(runId: number, sel: Selection, ctx: SelectionContext) {
    const pid = chatId();
    push({ id: pid, kind: "progress", runId, stages: stagesOf(["model select → insight types", "model generate → proposed questions"]) });
    let types: InsightType[] = [];
    let questions: string[] = [];
    const ok = await runStages(
      runId,
      pid,
      [
        async () => void (types = await post<InsightType[]>("/api/questions/types", { task, context: ctx })),
        async () => void (questions = await post<string[]>("/api/questions/propose", { task, context: ctx, types })),
      ],
      () => onSelect(sel),
    );
    if (ok) push({ id: chatId(), kind: "questions", runId, types, questions });
  }

  /** P3 [human select] chosen_question → [model generate]~ text_insights → [tool_1 execute] */
  async function onChooseQuestion(itemId: string, question: string) {
    const sel = currentSelection;
    const ctx = ctxRef.current;
    if (!sel || !ctx) return;
    update(itemId, (it) => ({ ...it, chosen: question }));
    const runId = runRef.current;
    const pid = chatId();
    push({ id: pid, kind: "progress", runId, stages: stagesOf(["model generate → text insights", "tool_1 execute → annotate views & save step"]) });
    let findings: TextInsight[] = [];
    setBusy(true);
    await runStages(
      runId,
      pid,
      [
        async () => {
          findings = await post<TextInsight[]>("/api/questions/analyze", { task, context: ctx, ids: sel.ids, question });
          if (!isStale(runId)) push({ id: chatId(), kind: "textInsights", question, insights: findings });
        },
        async () => {
          const anns: Annotation[] = findings.slice(0, 3).map((f, i) => ({ id: `t${i}`, view: f.view, text: f.finding, ids: f.evidence, source: "question" }));
          await annotateAndSave(anns, {
            mode: "question",
            selection: ctx.selection,
            question,
            insights: findings.map((f) => ({ text: f.finding, detail: `evidence: reviews ${f.evidence.map((x) => "#" + x).join(", ")}`, ids: f.evidence, view: f.view })),
          });
        },
      ],
      () => {
        update(itemId, (it) => ({ ...it, chosen: undefined }));
      },
    );
    setBusy(false);
  }

  /** [human select] current_selection → [tool_1 execute] views_2 + selection_context, then P2 or P3 */
  function onSelectImpl(sel: Selection | null) {
    {
      const runId = ++runRef.current;
      setItems((xs) => xs.map((x) => (x.kind === "questions" && !x.chosen ? { ...x, stale: true } : x)));
      setHighlight(null);
      setAnnotations([]);
      if (!sel || sel.ids.length === 0) {
        setCurrentSelection(null);
        ctxRef.current = null;
        if (sel) push({ id: chatId(), kind: "info", text: "The selection is empty." });
        return;
      }
      setCurrentSelection(sel);
      const ctx = captureSelectionContext(data, sel, VIEWS);
      ctxRef.current = ctx;
      push({ id: chatId(), kind: "selection", text: sel.description, count: sel.ids.length });
      if (mode === "direct") runDirect(runId, sel, ctx);
      else runQuestion(runId, sel, ctx);
    }
  }
  // Views keep a stable callback; it always calls the latest implementation (current mode and task).
  const onSelectRef = useRef(onSelectImpl);
  onSelectRef.current = onSelectImpl;
  const onSelect = useCallback((sel: Selection | null) => onSelectRef.current(sel), []);

  // ───────── Process 4: open-question answering ─────────
  async function onAsk(question: string) {
    push({ id: chatId(), kind: "user", text: question });
    const runId = runRef.current;
    const pid = chatId();
    push({ id: pid, kind: "progress", runId, stages: stagesOf(["model generate → answer + source locations", "tool_1 execute → highlight source data"]) });
    setBusy(true);
    let res: { answer: string; sources: number[]; view: ViewId } | null = null;
    const viewState = {
      description: currentSelection
        ? `All ${data.length} reviews are displayed; ${currentSelection.ids.length} are selected (${currentSelection.description}) and emphasized in every view.${annotations.length ? ` Current annotations: ${annotations.map((a) => a.text).join(" | ")}` : ""}`
        : `All ${data.length} reviews are displayed; nothing is selected.`,
      selectionIds: currentSelection?.ids ?? [],
    };
    await runStages(
      runId,
      pid,
      [
        async () => {
          res = await post("/api/ask", { question, viewState });
          push({ id: chatId(), kind: "answer", question, ...res! });
        },
        async () => {
          if (res!.sources.length) showSources(res!.sources, res!.view, res!.answer);
        },
      ],
      () => onAsk(question),
    );
    setBusy(false);
  }

  function showSources(ids: number[], view: ViewId, answer?: string) {
    setHighlight({ ids, view });
    if (answer) {
      setAnnotations((as) => [
        ...as.filter((a) => a.source !== "answer"),
        { id: "answer", view, text: answer.length > 220 ? answer.slice(0, 217) + "…" : answer, ids, source: "answer" },
      ]);
    }
  }

  // ───────── Process 1: onboarding tutorial ─────────
  async function loadTour(regenerate = false) {
    setTourLoading(true);
    setTourError(null);
    try {
      setTourSteps(await post<TourStep[]>("/api/tour", { regenerate }));
    } catch (e) {
      setTourError((e as Error).message);
    } finally {
      setTourLoading(false);
    }
  }
  useEffect(() => {
    if (systemSpec) loadTour(false);
  }, [systemSpec]);

  // ───────── Process 5: selective report generation ─────────
  async function onEndRound() {
    runRef.current++;
    setHistory(await post<History>("/api/history/end"));
    push({ id: chatId(), kind: "info", text: "Analysis round ended. Your next saved step starts a new round." });
  }

  async function generateReport(roundId: string) {
    const roundIndex = history.rounds.findIndex((r) => r.id === roundId);
    const base: ReportState = {
      roundLabel: `Round ${roundIndex + 1}`,
      stages: stagesOf(["tool_1 extract → history + screenshots", "model generate → report draft", "model translate → LaTeX", "tool_1 execute → slides"]),
      screenshots: [],
    };
    setReport(base);
    setPage("report");
    const setRS = (fn: (r: ReportState) => ReportState) => setReport((r) => (r ? fn(r) : r));
    const stage = (k: number, status: Stage["status"]) => setRS((r) => ({ ...r, stages: r.stages.map((s, i) => (i === k ? { ...s, status } : s)) }));
    let k = 0;
    try {
      stage(k, "running");
      const ex = await post<{ selectedHistory: Round; screenshots: { name: string; caption: string; src: string }[] }>("/api/report/extract", { roundId });
      const refs = ex.screenshots.map(({ name, caption }) => ({ name, caption }));
      setRS((r) => ({ ...r, screenshots: ex.screenshots }));
      stage(k++, "done");
      stage(k, "running");
      const draft = await post<string>("/api/report/draft", { selectedHistory: ex.selectedHistory, screenshots: refs });
      setRS((r) => ({ ...r, draft }));
      stage(k++, "done");
      stage(k, "running");
      const latex = await post<string>("/api/report/latex", { draft, screenshots: refs });
      setRS((r) => ({ ...r, latex }));
      stage(k++, "done");
      stage(k, "running");
      const slides = await post<Slide[]>("/api/report/render", { latex, screenshots: ex.screenshots });
      setRS((r) => ({ ...r, slides }));
      stage(k, "done");
    } catch (e) {
      stage(k, "error");
      setRS((r) => ({ ...r, error: (e as Error).message }));
    }
  }

  if (loadError) return <div className="pad error">Could not reach the backend: {loadError}</div>;
  if (!systemSpec || !data.length) return <div className="pad muted">Loading…</div>;

  const viewProps: ViewProps = { data, selection: currentSelection, annotations, highlight, onSelect };
  return (
    <div className="app">
      <header>
        <div className="brand">
          <b>{systemSpec.name}</b> <span className="muted small">with System X assistant</span>
        </div>
        <label className="task" data-tour="task">
          <span>Analysis task</span>
          <input value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Find out why some cities get worse ratings" />
        </label>
        <div className="head-actions">
          <div className="pop-anchor">
            <button onClick={() => setTourPanel((v) => !v)}>Onboarding {tourLoading ? "…" : ""}</button>
            {tourPanel && (
              <TourPanel
                steps={tourSteps}
                loading={tourLoading}
                error={tourError}
                onRegenerate={() => loadTour(true)}
                onStart={(i) => {
                  setTourPanel(false);
                  setTourIndex(i);
                }}
                onClose={() => setTourPanel(false)}
              />
            )}
          </div>
          <button className={page === "report" ? "on" : ""} onClick={() => setPage(page === "report" ? "analysis" : "report")}>
            {page === "report" ? "Analysis" : "Report view"}
          </button>
        </div>
      </header>

      <main>
        {page === "analysis" ? (
          <section className="views">
            {VIEWS.map((v) => {
              const C = VIEW_COMPONENTS[v];
              return (
                <div key={v} className={`view ${highlight?.view === v ? "view-hi" : ""}`} data-view={v} data-tour={v}>
                  <div className="view-title">
                    {viewTitle[v]}
                    {currentSelection?.view === v && (
                      <button className="link small" onClick={() => onSelect(null)}>
                        clear selection
                      </button>
                    )}
                  </div>
                  <C {...viewProps} />
                </div>
              );
            })}
          </section>
        ) : (
          <section className="report-wrap">
            <ReportView key={report?.roundLabel} report={report} onRetry={() => selectedRound && generateReport(selectedRound)} onBack={() => setPage("analysis")} />
          </section>
        )}
        <ChatPanel
          items={items}
          mode={mode}
          setMode={setMode}
          busy={busy}
          onChooseQuestion={onChooseQuestion}
          onAsk={onAsk}
          onShowSources={(ids, view) => showSources(ids, view)}
          hasHighlight={!!highlight}
          onClearHighlight={() => {
            setHighlight(null);
            setAnnotations((as) => as.filter((a) => a.source !== "answer"));
          }}
        />
      </main>

      <InteractionStream
        history={history}
        selectedRound={selectedRound}
        onSelectRound={setSelectedRound}
        onGenerateReport={generateReport}
        onEndRound={onEndRound}
        busy={report?.stages.some((s) => s.status === "running") ?? false}
      />

      {tourIndex !== null && tourSteps && (
        <TourOverlay steps={tourSteps} index={tourIndex} setIndex={setTourIndex} onClose={() => setTourIndex(null)} />
      )}
    </div>
  );
}
