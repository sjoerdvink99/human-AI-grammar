import { useCallback, useEffect, useRef, useState } from "react";
import { api, AppState } from "./api";
import AnnotationPanel from "./components/AnnotationPanel";
import DataPanel from "./components/DataPanel";
import DiscoveryPanel from "./components/DiscoveryPanel";
import ResultsPanel from "./components/ResultsPanel";

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // bumps when a background job finishes
  const [error, setError] = useState<string>("");
  const wasRunning = useRef(false);

  const onError = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);
  const refresh = useCallback(() => {
    api
      .state()
      .then((s) => {
        setState(s);
        if (wasRunning.current && !s.job.running) {
          setVersion((v) => v + 1);
          if (s.job.error) setError(`${s.job.kind} failed: ${s.job.error}`);
        }
        wasRunning.current = s.job.running;
      })
      .catch(onError);
  }, [onError]);

  useEffect(refresh, []);
  useEffect(() => {
    if (!state?.job.running) return;
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [state?.job.running]);

  useEffect(() => {
    if (state && active && !state.classes.some((c) => c.name === active)) setActive(null);
  }, [state?.classes.map((c) => c.name).join(",")]);

  if (!state) return <div className="boot">Connecting to backend…</div>;
  const job = state.job;
  const labels = Object.keys(state.label_counts).sort();
  const newClasses = state.classes.filter((c) => c.trained).map((c) => c.name);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">discover unknown object classes · curate images and feature phrases · tune the detector</span>
        <div className="steps">
          <Step n={1} label="Detect unknowns" done={state.crops > 0} />
          <Step n={2} label="Name a class" done={state.classes.length > 0} />
          <Step n={3} label="Phrases & images" done={state.classes.some((c) => c.selected_phrases && c.curated_simple + c.curated_hard)} />
          <Step n={4} label="Tune & evaluate" done={state.rounds > 0} />
        </div>
      </header>

      {(job.running || error) && (
        <div className={`banner ${error ? "err" : ""}`}>
          {job.running && (
            <>
              <span className="spinner" /> <b>{job.kind}</b> — {job.message}
              <div className="progress">
                <div style={{ width: `${job.progress * 100}%` }} />
              </div>
            </>
          )}
          {error && (
            <>
              <span>{error}</span>
              <button className="link" onClick={() => setError("")}>
                dismiss
              </button>
            </>
          )}
        </div>
      )}

      <main>
        <section className="panel data">
          <h2 className="panel-title">Data & classes</h2>
          <DataPanel state={state} refresh={refresh} active={active} setActive={setActive} onError={onError} />
        </section>
        <section className="panel discovery">
          <h2 className="panel-title">Class discovery</h2>
          <DiscoveryPanel
            unknownCount={state.unknown}
            version={version}
            onCreated={(n) => {
              setActive(n);
              refresh();
            }}
            onError={onError}
          />
        </section>
        <section className="panel annotation">
          <h2 className="panel-title">Annotation</h2>
          <AnnotationPanel name={active} job={job} version={version} refresh={refresh} onError={onError} />
        </section>
        <section className="panel results-panel">
          <h2 className="panel-title">Results display</h2>
          <ResultsPanel version={version} labels={labels} newClasses={newClasses} onError={onError} />
        </section>
      </main>
    </div>
  );
}

function Step({ n, label, done }: { n: number; label: string; done: boolean }) {
  return (
    <span className={`step ${done ? "done" : ""}`}>
      <b>{done ? "✓" : n}</b> {label}
    </span>
  );
}
