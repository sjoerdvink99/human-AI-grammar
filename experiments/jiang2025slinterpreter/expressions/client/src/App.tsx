import { useCallback, useEffect, useState } from "react";
import type { AppStateSummary, KGNode } from "../../shared/types.ts";
import { api, type GeneInfo } from "./api.ts";
import { Pipeline } from "./views/Pipeline.tsx";
import { Explore } from "./views/Explore.tsx";
import { Refine } from "./views/Refine.tsx";
import { Groups } from "./views/Groups.tsx";

type Tab = "pipeline" | "explore" | "refine" | "groups";
const TABS: [Tab, string, string][] = [
  ["pipeline", "1 · Build & train", "Process 1"],
  ["explore", "2 · Explore predictions", "Process 2"],
  ["refine", "3 · Refine model", "Process 3"],
  ["groups", "4 · Gene groups", "Process 4"],
];

export function App() {
  const [state, setState] = useState<AppStateSummary | null>(null);
  const [tab, setTab] = useState<Tab>("pipeline");
  const [nodes, setNodes] = useState<Map<string, KGNode>>(new Map());
  const [genes, setGenes] = useState<GeneInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      setState(s);
      setError(null);
      return s;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(async () => {
      const s = await refresh();
      if (s?.ready && s.pipeline.every((p) => p.status !== "running")) clearInterval(t);
    }, 1200);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (!state?.ready) return;
    api.nodes().then((ns) => setNodes(new Map(ns.map((n) => [n.id, n]))));
    api.genes().then(setGenes);
  }, [state?.ready]);

  const current = state?.versions.find((v) => v.version === state.currentVersion);
  const tabEnabled = (t: Tab) => t === "pipeline" || (state?.ready ?? false) && (t !== "groups" || state?.latestModifiedVersion != null);

  return (
    <div className="app">
      <header>
        <div className="title"><b>System X</b> <span className="muted">synthetic-lethality prediction · knowledge-graph explanations</span></div>
        {current && (
          <div className="model-badge">
            current model <b>v{current.version}</b> (KG v{current.kgVersion})
            {current.performance.slice(0, 3).map((p) => <span key={p.metric} className="metric">{p.metric} <b>{p.value.toFixed(2)}</b></span>)}
          </div>
        )}
        <div className="muted small">model_1 provider: {state?.modelProvider ?? "…"}</div>
      </header>
      <nav>
        {TABS.map(([t, label, sub]) => (
          <button key={t} className={tab === t ? "active" : ""} disabled={!tabEnabled(t)} onClick={() => setTab(t)}
            title={t === "groups" && !tabEnabled(t) ? "Needs predictions_2: run one refinement round in tab 3 first" : sub}>
            {label}
          </button>
        ))}
      </nav>
      {error && <div className="error">Server: {error}</div>}
      <main>
        {state && tab === "pipeline" && <Pipeline state={state} genes={genes} onRerun={async () => { await api.runPipeline(); refresh(); setTimeout(refresh, 500); }} refresh={refresh} />}
        {state?.ready && tab === "explore" && <Explore version={state.currentVersion!} nodes={nodes} genes={genes} />}
        {state?.ready && tab === "refine" && <Refine state={state} nodes={nodes} refresh={refresh} />}
        {state?.ready && tab === "groups" && state.latestModifiedVersion != null && <Groups version={state.latestModifiedVersion} nodes={nodes} />}
      </main>
    </div>
  );
}
