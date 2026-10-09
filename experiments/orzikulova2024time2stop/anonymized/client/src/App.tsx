import { useCallback, useEffect, useState } from "react";
import { api, type ClientState } from "./api";
import { CorpusView } from "./CorpusView";
import { TeachView } from "./TeachView";
import { FeaturesView } from "./FeaturesView";
import { Sidebar } from "./Sidebar";

type Tab = "corpus" | "teach" | "features";

export function App() {
  const [state, setState] = useState<ClientState | null>(null);
  const [tab, setTab] = useState<Tab>("corpus");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    api("state").then(setState, (e) => setError(e.message));
  }, []);

  /** Run a server action, showing a pending message and surfacing errors. */
  const run = useCallback(async (label: string, path: string, body: unknown = {}) => {
    setPending(label);
    setError(null);
    try {
      const s = await api(path, body);
      setState(s);
      return s;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setPending(null);
    }
  }, []);

  if (!state) return <div className="boot">{error ?? "Loading…"}</div>;
  const hasClassifier = state.classifiers.length > 0;

  return (
    <div className="app">
      <header>
        <h1>System X <span>teach a text classifier</span></h1>
        <nav>
          <button className={tab === "corpus" ? "active" : ""} onClick={() => setTab("corpus")}>
            1 · Select &amp; seed
          </button>
          <button className={tab === "teach" ? "active" : ""} disabled={!hasClassifier} onClick={() => setTab("teach")}>
            2 · Teach
          </button>
          <button className={tab === "features" ? "active" : ""} disabled={state.featureCount === 0} onClick={() => setTab("features")}>
            Features
          </button>
        </nav>
        <button
          className="ghost"
          onClick={() => confirm("Discard the corpus, labels and classifiers?") && run("Resetting", "reset")}
        >
          Reset
        </button>
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}
      {pending && <div className="pending"><span className="spinner" /> {pending}…</div>}
      <div className={hasClassifier ? "layout with-sidebar" : "layout"}>
        <main>
          {tab === "corpus" && <CorpusView state={state} run={run} pending={!!pending} onTrained={() => setTab("teach")} />}
          {tab === "teach" && <TeachView state={state} run={run} pending={pending} />}
          {tab === "features" && <FeaturesView state={state} setState={setState} setError={setError} />}
        </main>
        {hasClassifier && <Sidebar state={state} run={run} />}
      </div>
    </div>
  );
}

export type Run = (label: string, path: string, body?: unknown) => Promise<ClientState | null>;
