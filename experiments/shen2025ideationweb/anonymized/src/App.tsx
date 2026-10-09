import { useEffect, useRef, useState } from "react";
import type { IdeaGraph, NoteRecord } from "../shared/types";
import { findNode } from "../shared/tools";
import { GraphView, KIND_COLORS, type GraphViewHandle } from "./GraphView";
import { TopicPanel } from "./panels/TopicPanel";
import { ExpandPanel } from "./panels/ExpandPanel";
import { ManualPanel } from "./panels/ManualPanel";
import { NodePanel } from "./panels/NodePanel";
import { ExportPanel } from "./panels/ExportPanel";
import { NotesPanel } from "./panels/NotesPanel";

const STORE_KEY = "idea-map-state-v1";

interface Persisted {
  topic: string; // r1
  graph: IdeaGraph | null; // r4
  notes: NoteRecord[]; // r25 (one per extracted node)
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { topic: "", graph: null, notes: [] };
}

export interface Shared {
  graph: IdeaGraph;
  setGraph(g: IdeaGraph): void;
  topic: string;
  selection: string[]; // r10 / r14 / r21 / r24
  setSelection(ids: string[]): void;
  busy: string | null;
  run(label: string, fn: () => Promise<void> | void): Promise<void>;
}

export default function App() {
  const initial = useRef(load()).current;
  const [topic, setTopic] = useState(initial.topic);
  const [graph, setGraph] = useState<IdeaGraph | null>(initial.graph);
  const [notes, setNotes] = useState<NoteRecord[]>(initial.notes);
  const [selection, setSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const viewRef = useRef<GraphViewHandle>(null);

  useEffect(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ topic, graph, notes }));
  }, [topic, graph, notes]);

  // Drop selected ids that no longer exist (e.g. after regenerating the map).
  useEffect(() => {
    if (graph) setSelection((s) => s.filter((id) => findNode(graph, id)));
    else setSelection([]);
  }, [graph]);

  async function run(label: string, fn: () => Promise<void> | void) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const shared: Shared | null = graph
    ? { graph, setGraph, topic, selection, setSelection, busy, run }
    : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◎</span> Idea Map
        </div>
        <div className="legend">
          {Object.entries(KIND_COLORS).map(([k, c]) => (
            <span key={k} className="legend-item">
              <i style={{ borderColor: c, background: k === "root" ? c : "#fff" }} /> {k}
            </span>
          ))}
          <span className="legend-item">
            <i style={{ borderStyle: "dashed", borderColor: "#6b7280" }} /> written by you
          </span>
        </div>
        {busy && <div className="busy-pill"><span className="spinner" /> {busy}…</div>}
      </header>

      {error && (
        <div className="error-bar" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>dismiss</button>
        </div>
      )}

      <div className="columns">
        <aside className="left">
          <TopicPanel
            topic={topic}
            setTopic={setTopic}
            hasGraph={!!graph}
            busy={busy}
            run={run}
            onGraph={(g, prompt) => {
              setGraph(g);
              setSelection([]);
              setLastPrompt(prompt);
            }}
          />
          {shared && <ExpandPanel s={shared} onPrompt={setLastPrompt} />}
          {shared && <ManualPanel s={shared} />}
          {shared && <ExportPanel s={shared} />}
          {lastPrompt && (
            <details className="panel prompt-peek">
              <summary>Last composed model prompt</summary>
              <pre>{lastPrompt}</pre>
            </details>
          )}
        </aside>

        <main className="center">
          {graph ? (
            <>
              <GraphView ref={viewRef} graph={graph} selection={selection} onSelectionChange={setSelection} />
              <div className="canvas-hint">
                Click a node to select · Shift-click or shift-drag to select several ·{" "}
                <button className="link" onClick={() => viewRef.current?.fit()}>fit view</button>
              </div>
            </>
          ) : (
            <div className="empty">
              <h2>Start with a topic</h2>
              <p>Describe what you want to explore on the left. A model proposes first branches and builds the map.</p>
            </div>
          )}
        </main>

        <aside className="right">
          {shared && (
            <NodePanel
              s={shared}
              onPrompt={setLastPrompt}
              onExtract={(note) => setNotes((ns) => [note, ...ns])}
            />
          )}
          <NotesPanel notes={notes} setNotes={setNotes} graph={graph} onFocus={(id) => graph && findNode(graph, id) && setSelection([id])} />
        </aside>
      </div>
    </div>
  );
}
