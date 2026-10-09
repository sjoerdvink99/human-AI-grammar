import { useRef, useState } from "react";
import { CodeEditor } from "./components/CodeEditor";
import { GraphView } from "./components/GraphView";
import { sanitizeFlowchart } from "./shared/tools/graphEngine";
import { FlowchartSchema } from "./shared/types";
import { useAppState } from "./state";
import { AnalysisPanel } from "./views/AnalysisPanel";
import { CandidatesPanel } from "./views/CandidatesPanel";
import { ConfigPanel } from "./views/ConfigPanel";
import { DecomposeView } from "./views/DecomposeView";
import { GroupPanel } from "./views/GroupPanel";

type Mode = "workspace" | "decompose";
type Tab = "generate" | "group";

export default function App() {
  const app = useAppState();
  const [mode, setMode] = useState<Mode>("workspace");
  const [tab, setTab] = useState<Tab>("generate");
  const [selectedIds, setSelectedIds] = useState<string[]>([]); // r11 (as node ids)
  const [previewIds, setPreviewIds] = useState<string[]>([]); // r16/r17 preview
  const fileRef = useRef<HTMLInputElement>(null);

  const onNodeClick = (id: string, additive: boolean) => {
    setTab("group");
    setSelectedIds((cur) => (additive ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : cur.length === 1 && cur[0] === id ? [] : [id]));
    setPreviewIds([]);
  };

  const goto = (i: number) => {
    app.gotoVersion(i);
    setSelectedIds([]);
    setPreviewIds([]);
  };

  const importStart = async (file: File) => {
    try {
      const parsed = FlowchartSchema.parse(JSON.parse(await file.text()));
      app.setStartFlowchart(sanitizeFlowchart(parsed).flowchart);
    } catch (e) {
      alert(`Not a valid flowchart JSON: ${(e as Error).message}`);
    }
  };

  const exportCurrent = () => {
    const blob = new Blob([JSON.stringify(app.flowchart, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "flowchart.json";
    a.click();
  };

  return (
    <div className="app">
      <header>
        <h1>Code → Flowchart</h1>
        <nav className="segmented">
          <button className={mode === "workspace" ? "on" : ""} onClick={() => setMode("workspace")}>
            Workspace
          </button>
          <button className={mode === "decompose" ? "on" : ""} onClick={() => setMode("decompose")}>
            Decompose
          </button>
        </nav>
        <span className="spacer" />
        <button onClick={() => fileRef.current?.click()} title="Import a flowchart JSON as the starting flowchart (r5_1)">
          Import starting flowchart
        </button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importStart(e.target.files[0])} />
        <button onClick={exportCurrent} disabled={!app.flowchart.nodes.length}>
          Export flowchart
        </button>
        <button onClick={() => confirm("Clear flowcharts, history and settings?") && app.reset()}>Reset</button>
      </header>

      {mode === "decompose" ? (
        <DecomposeView app={app} />
      ) : (
        <main className="workspace">
          <section className="pane code-pane">
            <div className="pane-head">
              <h3>Code</h3>
            </div>
            <CodeEditor value={app.code} onChange={app.setCode} language={app.analysis.language} />
            <AnalysisPanel {...app.analysis} />
          </section>

          <section className="pane graph-pane">
            <div className="pane-head">
              <h3>Flowchart</h3>
              <span className="chip small">{app.currentTag}</span>
              <span className="muted small ellipsis">{app.flowchart.title}</span>
            </div>
            <div className="versions">
              <button disabled={app.currentVersion < 0} onClick={() => goto(app.currentVersion - 1)} title="previous version">
                ↶
              </button>
              <button disabled={app.currentVersion >= app.versions.length - 1} onClick={() => goto(app.currentVersion + 1)} title="next version">
                ↷
              </button>
              <div className="version-list">
                <button className={app.currentVersion === -1 ? "on" : ""} onClick={() => goto(-1)} title="starting flowchart">
                  r5_1 start
                </button>
                {app.versions.map((v, i) => (
                  <button key={v.at + "-" + i} className={app.currentVersion === i ? "on" : ""} onClick={() => goto(i)} title={v.note}>
                    {v.tag} · {v.note}
                  </button>
                ))}
              </div>
            </div>
            <GraphView
              flowchart={app.flowchart}
              direction={app.genConfig.direction}
              selectedIds={new Set(selectedIds)}
              highlightIds={new Set(previewIds)}
              onNodeClick={onNodeClick}
              emptyText="No flowchart yet — generate one from the panel on the right."
            />
            <div className="legend muted small">
              <span className="lg start">start/end</span>
              <span className="lg process">process</span>
              <span className="lg decision">decision</span>
              <span className="lg loop">loop</span>
              <span className="lg io">input/output</span>
              <span className="lg call">call</span>
              <span className="lg group">group</span>
            </div>
          </section>

          <aside className="pane side-pane">
            <div className="tabs">
              <button className={tab === "generate" ? "on" : ""} onClick={() => setTab("generate")}>
                Generate
              </button>
              <button className={tab === "group" ? "on" : ""} onClick={() => setTab("group")}>
                Group nodes {selectedIds.length ? `(${selectedIds.length})` : ""}
              </button>
            </div>
            {tab === "generate" ? (
              <>
                <ConfigPanel config={app.genConfig} onChange={app.setGenConfig} />
                <CandidatesPanel app={app} />
              </>
            ) : (
              <GroupPanel app={app} selectedIds={selectedIds} setSelectedIds={setSelectedIds} setPreviewIds={setPreviewIds} />
            )}
          </aside>
        </main>
      )}
    </div>
  );
}
