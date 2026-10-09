import { useCallback, useEffect, useState } from "react";
import { api, type AppState } from "./api";
import IngestView from "./views/IngestView";
import DiscoverView from "./views/DiscoverView";
import DescribeView from "./views/DescribeView";
import CollectView from "./views/CollectView";
import TrainView from "./views/TrainView";
import EvaluateView from "./views/EvaluateView";

export interface ViewProps {
  state: AppState;
  setState: (s: AppState) => void;
  /** run an async action with busy/error handling */
  run: (fn: () => Promise<AppState | void>) => Promise<void>;
  busy: boolean;
  go: (step: StepKey) => void;
}

const STEPS = [
  { key: "ingest", title: "1 · Ingest", sub: "P1 extract, categorise, embed" },
  { key: "discover", title: "2 · Discover", sub: "P2 map / P3 by example → name" },
  { key: "describe", title: "3 · Describe", sub: "P4 generate phrases" },
  { key: "collect", title: "4 · Collect", sub: "P5 score, threshold, pick" },
  { key: "train", title: "5 · Train", sub: "P6 text prior + classifier" },
  { key: "evaluate", title: "6 · Evaluate", sub: "P7 metrics" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [step, setStep] = useState<StepKey>("ingest");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => api.get("/api/state").then(setState), []);
  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  // poll while a background model job runs
  useEffect(() => {
    if (!state?.job?.running) return;
    const t = setInterval(() => refresh(), 1200);
    return () => clearInterval(t);
  }, [state?.job?.running, refresh]);

  const run = useCallback(async (fn: () => Promise<AppState | void>) => {
    setBusy(true);
    setError(null);
    try {
      const s = await fn();
      if (s && "crops" in s) setState(s);
      else await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  if (!state) return <div className="loading">Loading…</div>;
  const c = state.concept;
  const done: Record<StepKey, boolean> = {
    ingest: state.r4Ids.length > 0 && !!state.crops.some((x) => x.embedding),
    discover: !!c,
    describe: !!c?.keptPhrases?.length,
    collect: !!(c?.positives?.length && c?.negatives?.length),
    train: !!c?.model,
    evaluate: !!c?.metrics,
  };
  const props: ViewProps = { state, setState, run, busy: busy || !!state.job?.running, go: setStep };

  return (
    <div className="app">
      <header>
        <div className="brand">Concept Builder</div>
        <div className="concept-pill">
          {c ? (
            <>
              concept <b>{c.name}</b> <span className="muted">(r10, from {c.source === "map" ? "map" : "example"})</span>
            </>
          ) : (
            <span className="muted">no concept named yet</span>
          )}
        </div>
        <JobStatus state={state} />
      </header>
      <nav className="rail">
        {STEPS.map((s) => (
          <button key={s.key} className={`step ${step === s.key ? "active" : ""} ${done[s.key] ? "done" : ""}`} onClick={() => setStep(s.key)}>
            <span>{s.title}</span>
            <small>{s.sub}</small>
          </button>
        ))}
        <div className="rail-foot">
          <button
            className="ghost danger"
            onClick={() => confirm("Delete all images and the concept?") && run(() => api.post("/api/reset"))}
          >
            Reset workspace
          </button>
        </div>
      </nav>
      <main>
        {error && (
          <div className="error" onClick={() => setError(null)}>
            {error} <small>(click to dismiss)</small>
          </div>
        )}
        {step === "ingest" && <IngestView {...props} />}
        {step === "discover" && <DiscoverView {...props} />}
        {step === "describe" && <DescribeView {...props} />}
        {step === "collect" && <CollectView {...props} />}
        {step === "train" && <TrainView {...props} />}
        {step === "evaluate" && <EvaluateView {...props} />}
      </main>
    </div>
  );
}

function JobStatus({ state }: { state: AppState }) {
  const j = state.job;
  if (!j) return <div />;
  if (j.running)
    return (
      <div className="job">
        <span className="spinner" /> {j.name} {j.total ? `${j.done}/${j.total}` : ""}
        <progress value={j.done} max={Math.max(1, j.total)} />
      </div>
    );
  if (j.error) return <div className="job err">last job failed: {j.error}</div>;
  return <div className="job ok">✓ {j.name}</div>;
}
