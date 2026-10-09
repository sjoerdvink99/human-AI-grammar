import { useEffect, useMemo, useState } from "react";
import type { ConceptGraph, EditSelection, LinkCandidate, Relation } from "../shared/types";
import { addConcept, addLink, composeMap, findNodeByLabel, matchSuggestions, norm } from "../shared/tool1";
import { GraphView } from "./components/GraphView";
import { LinkPanel } from "./components/LinkPanel";
import { Inspector } from "./components/Inspector";
import { TextPanel } from "./components/TextPanel";
import { extract } from "./api";
import { SAMPLE } from "./sample";

const EMPTY: ConceptGraph = { nodes: [], edges: [] };
const KEY = "system-x-workspace-v1";

interface Workspace {
  r1: string;
  r2: string[];
  r3: ConceptGraph;
  r5: ConceptGraph | null;
}

function load(): Workspace {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? "");
    if (w && typeof w.r1 === "string") return w;
  } catch {}
  return { r1: "", r2: [], r3: EMPTY, r5: null };
}

export function App() {
  const init = useMemo(load, []);
  const [r1, setR1] = useState(init.r1); // source document
  const [r2, setR2] = useState<string[]>(init.r2); // extracted concepts
  const [r3, setR3] = useState<ConceptGraph>(init.r3); // reference graph
  const [r4, setR4] = useState<string[]>([]); // concepts ticked to seed the map
  const [r5, setR5] = useState<ConceptGraph | null>(init.r5); // the user's concept map
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState("");

  const [mode, setMode] = useState<"link" | "edit">("link");
  const [r8, setR8] = useState<string | null>(null); // link source node
  const [r9, setR9] = useState<LinkCandidate[]>([]); // link candidates
  const [r10, setR10] = useState<LinkCandidate | null>(null); // chosen link
  const [r14, setR14] = useState<EditSelection>(null); // edit selection
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify({ r1, r2, r3, r5 }));
  }, [r1, r2, r3, r5]);

  // process 1: [model_1 extract] r1 -> r2*, r3
  const runExtract = async () => {
    setError("");
    setExtracting(true);
    try {
      const res = await extract(r1);
      setR2(res.concepts);
      setR3(res.graph);
      setR4(res.concepts.slice(0, Math.min(6, res.concepts.length)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExtracting(false);
    }
  };

  // process 1: [tool_1 compose] r3 + r4* -> r5
  const buildMap = () => {
    if (r5 && r5.nodes.length && !confirm("Replace your current map with a new one built from the selected concepts?")) return;
    setR5(composeMap(r3, r4));
    resetSelections();
  };

  const resetSelections = () => {
    setR8(null);
    setR10(null);
    setR14(null);
  };

  // process 2: [tool_1 match] r2* + r5 -> r6*
  const r6 = useMemo(() => (r5 ? matchSuggestions(r2, r5) : []), [r2, r5]);
  // process 2: [human select] r7, [tool_1 modify] -> r5
  const addSuggestion = (r7: string) => r5 && setR5(addConcept(r5, r7));

  // process 3: [tool_1 modify] -> r5
  const commitLink = (c: LinkCandidate, r12: Relation, r13: string) => {
    if (!r5) return;
    setR5(addLink(r5, c, r12, r13));
    setR10(null);
  };

  const onMapNode = (id: string) => {
    if (mode === "edit") return setR14({ kind: "node", id }); // process 4: [human select] r14
    if (r8 && id !== r8) {
      const c = r9.find((x) => x.targetId === id);
      if (c) return setR10(c); // process 3: [human select] r10 directly on the map
    }
    setR8(id === r8 ? null : id); // process 3: [human select] r8
    setR10(null);
  };

  const onRefNode = (id: string) => {
    if (mode !== "link" || !r8) return;
    const lbl = r3.nodes.find((n) => n.id === id)?.label;
    const c = lbl && r9.find((x) => norm(x.targetLabel) === norm(lbl));
    if (c) setR10(c);
  };

  // highlight sets for the two graph views
  const mapCandidates = mode === "link" && !r10 ? r9.flatMap((c) => (c.targetId ? [c.targetId] : [])) : [];
  const refCandidates =
    mode === "link" && !r10 ? r9.flatMap((c) => findNodeByLabel(r3, c.targetLabel)?.id ?? []) : [];
  const r8Label = r5?.nodes.find((n) => n.id === r8)?.label;
  const refSelected = [r8Label, r10?.targetLabel].flatMap((l) => (l ? findNodeByLabel(r3, l)?.id ?? [] : []));
  const mapSelected =
    mode === "edit"
      ? r14?.kind === "node" ? [r14.id] : []
      : [r8, r10?.targetId].filter((x): x is string => !!x);

  const inMap = new Set((r5?.nodes ?? []).map((n) => norm(n.label)));

  return (
    <div className="app">
      <header>
        <h1>System X <span>concept map builder</span></h1>
        <div className="row">
          {r5 && <button className="primary" onClick={() => setShowText(true)}>Generate text from map</button>}
          <button className="link" onClick={() => {
            if (!confirm("Clear the whole workspace?")) return;
            setR1(""); setR2([]); setR3(EMPTY); setR4([]); setR5(null); resetSelections();
          }}>Reset</button>
        </div>
      </header>

      <main>
        <aside className="left">
          <section>
            <h2>1 · Document</h2>
            <textarea className="doc" value={r1} onChange={(e) => setR1(e.target.value)} placeholder="Paste a text to map…" />
            <div className="row">
              <button className="primary" disabled={extracting || r1.trim().length < 20} onClick={runExtract}>
                {extracting ? "Extracting…" : r2.length ? "Re-extract concepts" : "Extract concepts"}
              </button>
              {!r1 && <button className="link" onClick={() => setR1(SAMPLE)}>Use sample text</button>}
            </div>
            {extracting && <p className="loading">The model is reading the document…</p>}
            {error && <p className="error">{error}</p>}
          </section>

          {r2.length > 0 && (
            <section>
              <h2>2 · Concepts <span className="count">{r2.length}</span></h2>
              <p className="hint">Tick the concepts to start your map with.</p>
              <ul className="concepts">
                {r2.map((c) => (
                  <li key={c}>
                    <label>
                      <input
                        type="checkbox"
                        checked={r4.includes(c)}
                        onChange={(e) => setR4(e.target.checked ? [...r4, c] : r4.filter((x) => x !== c))}
                      />
                      {c}
                      {inMap.has(norm(c)) && <span className="tag">in map</span>}
                    </label>
                  </li>
                ))}
              </ul>
              <div className="row">
                <button className="link" onClick={() => setR4(r2)}>all</button>
                <button className="link" onClick={() => setR4([])}>none</button>
                <button className="primary" disabled={!r4.length} onClick={buildMap}>
                  Build map from {r4.length}
                </button>
              </div>
            </section>
          )}

          {r5 && (
            <section>
              <h2>3 · Suggestions <span className="count">{r6.length}</span></h2>
              <p className="hint">Concepts not yet in your map. Click to add.</p>
              <ul className="suggestions">
                {r6.map((s) => (
                  <li key={s.concept}>
                    <button onClick={() => addSuggestion(s.concept)} title={s.overlapsWith.length ? `shares words with: ${s.overlapsWith.join(", ")}` : ""}>
                      + {s.concept}
                      {s.score > 0 && <span className="tag">~ {s.overlapsWith.slice(0, 2).join(", ")}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <section className="center">
          <div className="toolbar">
            <h2>Your map</h2>
            {r5 && (
              <div className="seg">
                <button className={mode === "link" ? "active" : ""} onClick={() => (setMode("link"), setR14(null))}>Link</button>
                <button className={mode === "edit" ? "active" : ""} onClick={() => (setMode("edit"), setR8(null), setR10(null))}>Edit</button>
              </div>
            )}
            {r5 && <span className="hint">{r5.nodes.length} concepts · {r5.edges.length} links</span>}
          </div>
          {r5 ? (
            <GraphView
              graph={r5}
              selectedNodes={mapSelected}
              candidateNodes={mapCandidates}
              selectedEdge={mode === "edit" && r14?.kind === "edge" ? r14.id : null}
              onNodeClick={onMapNode}
              onEdgeClick={(id) => mode === "edit" && setR14({ kind: "edge", id })}
              onBackgroundClick={resetSelections}
            />
          ) : (
            <div className="empty">Extract concepts, tick a few, and build your map.</div>
          )}
          {showText && r5 && <TextPanel r5={r5} onClose={() => setShowText(false)} />}
        </section>

        <aside className="right">
          <section className="ref">
            <h2>Reference graph <span className="count">{r3.edges.length} relations</span></h2>
            {r3.nodes.length ? (
              <GraphView graph={r3} accent="#7c66dc" selectedNodes={refSelected} candidateNodes={refCandidates} onNodeClick={onRefNode} />
            ) : (
              <div className="empty small">Extracted from the document.</div>
            )}
          </section>
          {r5 && (
            <section className="panel">
              {mode === "link" ? (
                <LinkPanel r1={r1} r3={r3} r5={r5} r8={r8} r10={r10} setR10={setR10} onCommit={commitLink} onCandidates={setR9} />
              ) : (
                <Inspector r5={r5} r14={r14} setR5={setR5} clear={() => setR14(null)} />
              )}
            </section>
          )}
        </aside>
      </main>
    </div>
  );
}
