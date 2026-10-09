import { ReactFlowProvider } from "@xyflow/react";
import { useRef } from "react";
import { ChainCanvas } from "./components/ChainCanvas";
import { GoalPanel } from "./components/GoalPanel";
import { HumanSelectDialog } from "./components/HumanSelectDialog";
import { NodeEditor } from "./components/NodeEditor";
import { RunPanel } from "./components/RunPanel";
import type { Chain } from "./engine/types";
import { PRESETS } from "./presets";
import { getState, resetState, setState, uid, useStore } from "./state/store";

function loadPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (getState().chain.nodes.length > 2 && !confirm("Replace the current chain with this example?")) return;
  resetState({
    application_goal: p.goal,
    subtasks: p.subtasks.map(([text, nodeId]) => ({
      id: uid("t_"),
      text,
      nodeId,
      kind: p.chain.nodes.find((n) => n.id === nodeId)?.type ?? "llm",
    })),
    chain: structuredClone(p.chain),
    chain_input: p.sampleInput,
    tab: "run",
  });
}

function exportChain() {
  const s = getState();
  const blob = new Blob(
    [JSON.stringify({ application_goal: s.application_goal, subtasks: s.subtasks, chain: s.chain }, null, 2)],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "chain.json";
  a.click();
}

export default function App() {
  const tab = useStore((s) => s.tab);
  const version = useStore((s) => s.chain.version);
  const canvasKey = useStore((s) => s.canvasKey);
  const fileRef = useRef<HTMLInputElement>(null);

  const importChain = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      const chain = j.chain as Chain;
      if (!Array.isArray(chain?.nodes) || !Array.isArray(chain?.edges)) throw new Error("missing chain.nodes / chain.edges");
      resetState({ application_goal: j.application_goal ?? "", subtasks: j.subtasks ?? [], chain });
    } catch (e) {
      alert("Could not import: " + (e as Error).message);
    }
  };

  return (
    <div className="app">
      <header>
        <h1>
          System X <span className="muted">· chain builder</span>
        </h1>
        <div className="row">
          <select value="" onChange={(e) => loadPreset(e.target.value)}>
            <option value="">Load example chain…</option>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button onClick={exportChain}>Export</button>
          <button onClick={() => fileRef.current?.click()}>Import</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importChain(e.target.files[0])} />
          <button onClick={() => confirm("Start a new empty chain?") && resetState()}>New</button>
          <span className="muted">chain v{version}</span>
        </div>
      </header>
      <main>
        <aside className="left">
          <GoalPanel />
        </aside>
        <div className="canvas">
          <ReactFlowProvider key={canvasKey}>
            <ChainCanvas />
          </ReactFlowProvider>
        </div>
        <aside className="right">
          <nav className="tabs">
            <button className={tab === "node" ? "on" : ""} onClick={() => setState({ tab: "node" })}>
              Node
            </button>
            <button className={tab === "run" ? "on" : ""} onClick={() => setState({ tab: "run" })}>
              Run
            </button>
          </nav>
          <div className="tabbody">{tab === "node" ? <NodeEditor /> : <RunPanel />}</div>
        </aside>
      </main>
      <HumanSelectDialog />
    </div>
  );
}
