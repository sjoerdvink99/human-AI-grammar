import { useState } from "react";
import type { ExecutionResult, Suggestion } from "../shared/types";
import { ConceptMapView } from "./components/ConceptMapView";
import { DataTable } from "./components/DataTable";
import { NodeEditor } from "./components/NodeEditor";
import { DataSuggestPanel } from "./panels/DataSuggestPanel";
import { KnowledgeSuggestPanel } from "./panels/KnowledgeSuggestPanel";
import { OperationalizePanel } from "./panels/OperationalizePanel";
import { addChild, useStore } from "./state";

type Tab = "edit" | "data" | "knowledge" | "operationalize";
const TABS: { id: Tab; label: string; process: string }[] = [
  { id: "edit", label: "Edit map", process: "P1" },
  { id: "data", label: "Suggest from data", process: "P2" },
  { id: "knowledge", label: "Suggest from knowledge", process: "P3" },
  { id: "operationalize", label: "Operationalize", process: "P4" },
];

export function App() {
  const store = useStore();
  const { map, dataset, commit } = store;
  const [tab, setTab] = useState<Tab>("edit");
  // r3 / r13: the selected concept (selection categorical over the nodes of r1)
  const [selectedId, setSelectedId] = useState<string | null>(map.rootId);
  const [ghosts, setGhosts] = useState<{ parentId: string; items: Suggestion[] } | undefined>();
  const [highlight, setHighlight] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ name: string; values: ExecutionResult["values"] } | undefined>();

  const sel = selectedId && map.nodes[selectedId] ? selectedId : null;
  const tableHighlight = tab === "edit" && sel ? map.nodes[sel].columns : highlight;

  const switchTab = (t: Tab) => {
    setTab(t);
    setGhosts(undefined);
    setHighlight([]);
    if (t !== "operationalize") setPreview(undefined);
  };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">Concept map workbench</span>
        <div className="grow" />
        <span className="small">r1 version {store.version}</span>
        <button disabled={!store.canUndo} onClick={store.undo}>
          Undo
        </button>
        <button disabled={!store.canRedo} onClick={store.redo}>
          Redo
        </button>
        <button
          onClick={() => {
            if (confirm("Start a new concept map? (Undo history is kept.)")) {
              store.reset();
            }
          }}
        >
          New map
        </button>
      </header>
      <main>
        <section className="map-pane">
          <ConceptMapView
            map={map}
            selectedId={sel}
            onSelect={setSelectedId}
            ghosts={ghosts}
            onAddChild={(id) => {
              const [m, nid] = addChild(map, id);
              commit(m);
              setSelectedId(nid);
              switchTab("edit");
            }}
          />
        </section>
        <aside className="side-pane">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => switchTab(t.id)}>
                <span className="pnum">{t.process}</span> {t.label}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {/* panels stay mounted so in-progress results survive tab switches */}
            <div hidden={tab !== "edit"}>
              <NodeEditor map={map} dataset={dataset} selectedId={sel} commit={commit} onSelect={setSelectedId} />
            </div>
            <div hidden={tab !== "data"}>
              <DataSuggestPanel map={map} dataset={dataset} selectedId={sel} commit={commit} setGhosts={setGhosts} setHighlight={setHighlight} />
            </div>
            <div hidden={tab !== "knowledge"}>
              <KnowledgeSuggestPanel map={map} selectedId={sel} commit={commit} setGhosts={setGhosts} />
            </div>
            <div hidden={tab !== "operationalize"}>
              <OperationalizePanel map={map} dataset={dataset} selectedId={sel} setHighlight={setHighlight} setPreviewColumn={setPreview} />
            </div>
          </div>
        </aside>
        <section className="table-pane">
          <DataTable dataset={dataset} highlight={tableHighlight} extraColumn={tab === "operationalize" ? preview : undefined} onLoad={store.setDataset} />
        </section>
      </main>
    </div>
  );
}
