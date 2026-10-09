import { useEffect, useReducer, useState } from "react";
import { loadState, reducer, saveState, currentTable } from "./state.ts";
import { api } from "./api.ts";
import DataView from "./components/DataView.tsx";
import EvaluateView from "./components/EvaluateView.tsx";
import DashboardView from "./components/DashboardView.tsx";

type Tab = "data" | "evaluate" | "dashboard";

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  const [tab, setTab] = useState<Tab>(() => (state.evaluated.length ? "dashboard" : state.dataset ? "evaluate" : "data"));
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.templates().then((templates) => dispatch({ type: "setTemplates", templates })).catch((e) => setLoadError(String(e)));
  }, []);
  useEffect(() => saveState(state), [state]);

  const r5 = currentTable(state);
  const tabs: { id: Tab; label: string; enabled: boolean; hint: string }[] = [
    { id: "data", label: "1 · Data", enabled: true, hint: state.dataset ? `${state.dataset.rows.length} rows` : "load a table" },
    { id: "evaluate", label: "2 · Evaluate", enabled: !!state.dataset, hint: state.selection ?? "pick an evaluator" },
    { id: "dashboard", label: "3 · Dashboard", enabled: !!r5, hint: r5 ? `table v${state.currentVersion}` : "run an evaluation" },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System&nbsp;X <span>evaluate · compose · explore</span></div>
        <nav>
          {tabs.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} disabled={!t.enabled} onClick={() => setTab(t.id)}>
              {t.label}
              <small>{t.hint}</small>
            </button>
          ))}
        </nav>
        <button
          className="ghost"
          onClick={() => {
            if (confirm("Clear the dataset, evaluations, layout and notes?")) {
              dispatch({ type: "reset" });
              setTab("data");
            }
          }}
        >
          Reset
        </button>
      </header>
      {loadError && <div className="error banner">Could not reach the server: {loadError}</div>}
      <main>
        {tab === "data" && <DataView state={state} dispatch={dispatch} onNext={() => setTab("evaluate")} />}
        {tab === "evaluate" && <EvaluateView state={state} dispatch={dispatch} onNext={() => setTab("dashboard")} />}
        {tab === "dashboard" && r5 && <DashboardView state={state} dispatch={dispatch} table={r5} />}
      </main>
    </div>
  );
}
