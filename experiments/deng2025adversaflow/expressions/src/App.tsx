import { useCallback, useEffect, useState } from "react";
import type { WorkspaceState } from "../shared/types";
import type { IterationFocus } from "../shared/analysis";
import { api } from "./api";
import { ConfigPanel } from "./views/ConfigPanel";
import { RunBar } from "./views/RunBar";
import { MetricMonitor } from "./views/MetricMonitor";
import { TrainingFlow } from "./views/TrainingFlow";
import { ValidationFlow } from "./views/ValidationFlow";
import { IterationDetail } from "./views/IterationDetail";
import { SeedDistribution } from "./views/SeedDistribution";
import { EmbeddingView } from "./views/EmbeddingView";
import { FluctuationView } from "./views/FluctuationView";
import { CheckpointView } from "./views/CheckpointView";

type Tab = "training" | "prompts" | "validation" | "checkpoints";
const TABS: [Tab, string, string][] = [
  ["training", "Training", "Processes 1–3"],
  ["prompts", "Prompt space", "Process 4"],
  ["validation", "Validation", "Process 5"],
  ["checkpoints", "Checkpoints", "Process 6"],
];

export default function App() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [tab, setTab] = useState<Tab>("training");
  const [error, setError] = useState<string | null>(null);
  // P2 iteration_focus: selection state referring into training_history
  const [focus, setFocus] = useState<IterationFocus>({ iteration: null });

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [refresh]);

  const act = useCallback(
    async (fn: () => Promise<unknown>) => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message);
      }
      await refresh();
    },
    [refresh],
  );

  if (!state) return <div className="loading">Loading workspace…</div>;
  const config = state.configs[state.configs.length - 1];

  return (
    <div className="app">
      <header>
        <div className="brand">
          <strong>System X</strong> <span className="muted">red-teaming &amp; adversarial training workbench</span>
        </div>
        <nav>
          {TABS.map(([id, label, sub]) => (
            <button key={id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
              {label} <small>{sub}</small>
            </button>
          ))}
        </nav>
      </header>
      <RunBar state={state} act={act} />
      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}
      <main>
        {tab === "training" && (
          <div className="training-grid">
            <aside>
              <ConfigPanel config={config} versions={state.configs.length} disabled={state.status.running} act={act} />
              <SeedDistribution state={state} disabled={state.status.running} act={act} />
            </aside>
            <section className="main-col">
              <MetricMonitor metrics={state.metricsHistory} focus={focus} setFocus={setFocus} />
              <div className="two-col">
                <TrainingFlow pairs={state.trainingHistory} focus={focus} setFocus={setFocus} />
                <ValidationFlow history={state.validationHistory} />
              </div>
              <IterationDetail pairs={state.trainingHistory} focus={focus} setFocus={setFocus} />
            </section>
          </div>
        )}
        {tab === "prompts" && <EmbeddingView state={state} act={act} />}
        {tab === "validation" && <FluctuationView state={state} act={act} />}
        {tab === "checkpoints" && <CheckpointView state={state} act={act} />}
      </main>
    </div>
  );
}

export type Act = (fn: () => Promise<unknown>) => Promise<void>;
