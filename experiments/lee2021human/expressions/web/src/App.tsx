import { useCallback, useEffect, useState } from "react";
import { api, AppState } from "./api.ts";
import TrainView from "./components/TrainView.tsx";
import AssessView from "./components/AssessView.tsx";
import RulesHistory from "./components/RulesHistory.tsx";

type Tab = "train" | "assess" | "rules";

export default function App() {
  const [tab, setTab] = useState<Tab>("assess");
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    refresh().then(() => undefined);
  }, [refresh]);
  useEffect(() => {
    if (state && !state.assessment_model && tab === "assess" && state.sessions.length === 0) setTab("train");
    // only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state === null]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◉</span> System X <span className="muted">· rehabilitation exercise assessment</span>
        </div>
        <nav>
          <button className={tab === "train" ? "tab active" : "tab"} onClick={() => setTab("train")}>
            1 · Train model {state?.assessment_model ? "✓" : ""}
          </button>
          <button className={tab === "assess" ? "tab active" : "tab"} onClick={() => setTab("assess")}>
            2 · Assess patients
          </button>
          <button className={tab === "rules" ? "tab active" : "tab"} onClick={() => setTab("rules")}>
            Rules history (v{state?.assessment_rules.at(-1)?.version ?? 1})
          </button>
        </nav>
      </header>
      {error && <div className="error">{error}</div>}
      {!state ? (
        <div className="loading">Loading…</div>
      ) : tab === "train" ? (
        <TrainView state={state} refresh={refresh} />
      ) : tab === "assess" ? (
        <AssessView state={state} refresh={refresh} goTrain={() => setTab("train")} />
      ) : (
        <RulesHistory rules={state.assessment_rules} />
      )}
    </div>
  );
}
