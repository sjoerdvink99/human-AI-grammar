// System X — orchestrates the single process of the design (see README "Design mapping").
import { useMemo, useState } from "react";
import type { Dataset, PointPick, Predictions, Region, Round, View, ViewModel, ViewScore, ViewSpec } from "../shared/types.ts";
import { applyLabel, argmax, classesOf, evaluateSelection, extractSelectedPoints, selectTopViews, translateSpecToViews, uniformPredictions } from "../shared/tools.ts";
import { sampleDataset } from "../shared/sample.ts";
import { api } from "./api.ts";
import { DatasetPanel } from "./components/DatasetPanel.tsx";
import { SpecForm } from "./components/SpecForm.tsx";
import { ViewGallery, WeightBars } from "./components/ViewGallery.tsx";
import { Scatterplot } from "./components/Scatterplot.tsx";
import { SelectionPanel } from "./components/SelectionPanel.tsx";
import { HistoryPanel } from "./components/HistoryPanel.tsx";
import { classColor } from "./colors.ts";

type StepKey = "translate" | "trainView" | "evaluate" | "select" | "trainClassifier";
type StepStatus = "idle" | "running" | "done" | "error";
const STEP_LABELS: Record<StepKey, string> = {
  translate: "tool_1 translate → candidate views",
  trainView: "model_2 train → view model",
  evaluate: "model_2 evaluate → view scores",
  select: "tool_2 select → top views",
  trainClassifier: "model_1 train → new predictions",
};

const initialDataset = sampleDataset();

function defaultSpec(d: Dataset): ViewSpec {
  return { features: d.features.slice(0, 4), focus: "uncertainty", targetClass: null, maxViews: 3, note: "" };
}

export function App() {
  // r1, r2, r3
  const [dataset, setDataset] = useState<Dataset>(initialDataset);
  const [predictions, setPredictions] = useState<Predictions>(() => uniformPredictions(initialDataset, classesOf(initialDataset)));
  const [spec, setSpec] = useState<ViewSpec>(() => defaultSpec(initialDataset));
  // r4..r7
  const [views, setViews] = useState<View[] | null>(null);
  const [viewModel, setViewModel] = useState<ViewModel | null>(null);
  const [scores, setScores] = useState<ViewScore[] | null>(null);
  const [topViews, setTopViews] = useState<View[] | null>(null);
  // r8, r9, r12
  const [regions, setRegions] = useState<Region[]>([]);
  const [picks, setPicks] = useState<PointPick[]>([]);
  const [label, setLabel] = useState<string | null>(null);
  // loop history
  const [rounds, setRounds] = useState<Round[]>([]);
  const [steps, setSteps] = useState<Partial<Record<StepKey, { status: StepStatus; detail?: string }>>>({});
  const [error, setError] = useState<string | null>(null);
  const busy = Object.values(steps).some((s) => s?.status === "running");

  const setStep = (k: StepKey, status: StepStatus, detail?: string) => setSteps((s) => ({ ...s, [k]: { status, detail } }));

  // tool_2 extract -> r10, tool_2 evaluate -> r11 (deterministic, recomputed whenever r8/r9 change)
  const selected = useMemo(() => (topViews ? extractSelectedPoints(dataset, topViews, regions, picks) : []), [dataset, topViews, regions, picks]);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.rowId)), [selected]);
  const stats = useMemo(() => evaluateSelection(dataset, predictions, selected), [dataset, predictions, selected]);

  const classes = useMemo(() => [...new Set([...predictions.classes, ...classesOf(dataset)])], [predictions, dataset]);

  const resetRound = () => {
    setViews(null); setViewModel(null); setScores(null); setTopViews(null);
    setRegions([]); setPicks([]); setLabel(null);
  };

  const load = (d: Dataset, p: Predictions) => {
    setDataset(d); setPredictions(p); setSpec(defaultSpec(d)); setRounds([]); setSteps({}); setError(null);
    resetRound();
  };

  /** Steps 2–5, triggered by the human submitting r3; model_2 steps can be re-run with "Re-score". */
  const generate = async (reuseViews = false) => {
    setError(null);
    setRegions([]); setPicks([]); setLabel(null); setTopViews(null); setScores(null); setViewModel(null);
    let candidate = views;
    if (!reuseViews || !candidate) {
      setStep("translate", "running");
      candidate = translateSpecToViews(dataset, predictions, spec);
      setViews(candidate);
      setStep("translate", "done", `${candidate.length} views`);
    }
    try {
      setStep("trainView", "running"); setStep("evaluate", "idle"); setStep("select", "idle");
      const vm = await api.trainViewModel({
        spec,
        views: candidate,
        history: rounds,
        datasetSummary: { rows: dataset.rows.length, labelled: dataset.rows.filter((r) => r.label).length, classes },
      });
      setViewModel(vm);
      setStep("trainView", "done");
      setStep("evaluate", "running");
      const sc = await api.evaluateViews({ spec, views: candidate, viewModel: vm });
      setScores(sc);
      setStep("evaluate", "done");
      const top = selectTopViews(candidate, sc, spec.maxViews);
      setTopViews(top);
      setStep("select", "done", top.map((v) => `${v.x}×${v.y}`).join(", "));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setSteps((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v?.status === "running" ? { status: "error", detail: msg } : v])));
    }
  };

  /** r12 applied to r1, then model_1 train -> r2; returns to the spec state (loop). */
  const commitLabel = async () => {
    if (!label || !selected.length || !topViews) return;
    setError(null);
    const newDataset = applyLabel(dataset, selected, label);
    const labelledClasses = classesOf(newDataset);
    const usedViews = topViews.filter((v) => regions.some((r) => r.viewId === v.id) || picks.some((p) => p.viewId === v.id)).map((v) => v.id);
    let newPredictions: Predictions;
    if (labelledClasses.length < 2) {
      newPredictions = uniformPredictions(newDataset, labelledClasses, predictions.version);
      setStep("trainClassifier", "done", "skipped — needs labels from at least two classes");
    } else {
      setStep("trainClassifier", "running");
      try {
        const res = await api.trainClassifier({ dataset: newDataset, previous: predictions });
        newPredictions = { classes: res.classes, probs: res.probs, version: res.version };
        setStep("trainClassifier", "done", res.missing ? `${res.missing} rows kept previous prediction` : undefined);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
        setStep("trainClassifier", "error", msg);
        return; // nothing committed; the human can retry
      }
    }
    const changed = newDataset.rows.filter((r) => {
      const a = predictions.probs[r.id], b = newPredictions.probs[r.id];
      if (!a?.length || !b?.length) return true;
      return predictions.classes[argmax(a)] !== newPredictions.classes[argmax(b)];
    }).length;
    setRounds((rs) => [
      ...rs,
      {
        index: rs.length + 1,
        spec,
        shownViews: topViews.map((v) => v.id),
        usedViews,
        label,
        labelledCount: selected.length,
        predictionsVersion: newPredictions.version,
        changedPredictions: changed,
      },
    ]);
    setDataset(newDataset);
    setPredictions(newPredictions);
    resetRound();
    setSteps((s) => ({ trainClassifier: s.trainClassifier }));
  };

  const togglePick = (p: PointPick) =>
    setPicks((ps) => (ps.some((x) => x.rowId === p.rowId) ? ps.filter((x) => x.rowId !== p.rowId) : [...ps, p]));

  const topIds = new Set((topViews ?? []).map((v) => v.id));
  const stage = topViews ? "select" : views ? "views" : "spec";

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">· visual labelling loop</span></h1>
        <ol className="stages">
          <li className={stage === "spec" ? "on" : ""}>1 Request views</li>
          <li className={stage === "views" ? "on" : ""}>2 Score views</li>
          <li className={stage === "select" ? "on" : ""}>3 Select & label</li>
          <li>4 Retrain</li>
        </ol>
        <span className="muted">Round {rounds.length + 1}</span>
      </header>

      <div className="layout">
        <aside>
          <SpecForm spec={spec} features={dataset.features} classes={classes} onChange={setSpec} onSubmit={() => generate(false)} busy={busy} />
          <section className="panel">
            <h2>Pipeline</h2>
            <ul className="steps">
              {(Object.keys(STEP_LABELS) as StepKey[]).map((k) => {
                const s = steps[k];
                return (
                  <li key={k} className={s?.status ?? "idle"}>
                    <span className="dot" />
                    <span>{STEP_LABELS[k]}</span>
                    {s?.detail && <div className="muted tiny">{s.detail}</div>}
                  </li>
                );
              })}
            </ul>
            {error && <div className="warn">{error}</div>}
          </section>
          <HistoryPanel rounds={rounds} />
          <DatasetPanel dataset={dataset} predictions={predictions} selectedIds={selectedIds} onLoad={load} disabled={busy} />
        </aside>

        <main>
          {!views && (
            <section className="panel empty">
              <p>Choose features and a focus, then <b>Generate views</b>. Candidate scatterplots are scored by a view model; the best ones open below for brushing and labelling.</p>
              <div className="legend">
                {predictions.classes.map((c) => (
                  <span key={c}><span className="swatch" style={{ background: classColor(c, predictions.classes) }} />{c}</span>
                ))}
                <span className="muted small">filled & outlined = labelled · faint = uncertain prediction</span>
              </div>
            </section>
          )}

          {views && (
            <section className="panel">
              <div className="row between">
                <h2>Candidate views <span className="rep">r4 · visual*</span> + scores <span className="rep">r6 · evaluation*</span></h2>
                <button className="ghost" disabled={busy} onClick={() => generate(true)}>Re-score views</button>
              </div>
              <ViewGallery dataset={dataset} predictions={predictions} views={views} scores={scores} topIds={topIds} />
              {viewModel ? (
                <details className="mt" open>
                  <summary>View model <span className="rep">r5 · numeric</span> learned from your request{rounds.length ? ` and ${rounds.length} earlier round(s)` : ""}</summary>
                  <WeightBars model={viewModel} />
                </details>
              ) : (
                busy && <p className="muted">The view model is learning from your request…</p>
              )}
            </section>
          )}

          {topViews && (
            <div className="work">
              <section className="panel">
                <h2>Top views <span className="rep">r7 · visual*</span> — drag for regions <span className="rep">r8</span>, click for points <span className="rep">r9</span></h2>
                <div className="top-views">
                  {topViews.map((v) => (
                    <div key={v.id} className="top-view">
                      <Scatterplot
                        dataset={dataset}
                        predictions={predictions}
                        view={v}
                        width={360}
                        height={300}
                        interactive={!busy}
                        regions={regions}
                        picks={picks}
                        selectedIds={selectedIds}
                        onAddRegion={(r) => setRegions((rs) => [...rs, { ...r, id: crypto.randomUUID() }])}
                        onRemoveRegion={(id) => setRegions((rs) => rs.filter((r) => r.id !== id))}
                        onTogglePick={togglePick}
                      />
                      <div className="muted tiny">{scores?.find((s) => s.viewId === v.id)?.reason}</div>
                    </div>
                  ))}
                </div>
              </section>
              <SelectionPanel
                stats={stats}
                regions={regions.length}
                picks={picks.length}
                predictions={predictions}
                classes={classes}
                label={label}
                onLabel={setLabel}
                onClear={() => { setRegions([]); setPicks([]); }}
                onCommit={commitLabel}
                busy={busy}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
