import { useEffect, useMemo, useState } from "react";
import type { ClusterNode, Doc, Exploration, Highlight, OutlineNode, Paper } from "../shared/types.ts";
import { api } from "./lib/api.ts";
import * as O from "./lib/outline.ts";
import { Reader } from "./components/Reader.tsx";
import { DocLoader } from "./components/DocLoader.tsx";
import { HighlightList } from "./components/HighlightList.tsx";
import { ClusterTree } from "./components/ClusterTree.tsx";
import { ClusterDetail } from "./components/ClusterDetail.tsx";
import { Outline, type OutlineActions } from "./components/Outline.tsx";
import { OutlinePapers } from "./components/OutlinePapers.tsx";

function usePersisted<T>(key: string, init: () => T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {}
    return init();
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(v));
  }, [key, v]);
  return [v, setV] as const;
}

const PIPELINE: { step: string; actor: string; label: string }[] = [
  { step: "r4", actor: "tool_6 extract", label: "Find seed papers" },
  { step: "r5", actor: "tool_1 execute", label: "Build citation graph" },
  { step: "r6", actor: "model_1 translate", label: "Score relevance" },
  { step: "r7", actor: "tool_2 execute", label: "Retrieve papers" },
  { step: "r8", actor: "tool_3 match", label: "Match citation contexts" },
  { step: "r9", actor: "tool_4 extract", label: "Extract snippets" },
  { step: "r10", actor: "model_2 translate", label: "Embed snippets" },
  { step: "r11", actor: "tool_5 select", label: "Filter" },
  { step: "r13", actor: "tool_5 compose", label: "Cluster" },
  { step: "r14", actor: "model_3 generate", label: "Name clusters" },
];

export default function App() {
  // r1 versions: every document opened, so earlier ones can be revisited
  const [docs, setDocs] = usePersisted<Doc[]>("sx.docs", () => []);
  const [docId, setDocId] = usePersisted<string | null>("sx.docId", () => null);
  const [loading, setLoading] = useState(false);
  // r2 (all highlights, keyed by doc) and r3 (ticked ones)
  const [highlights, setHighlights] = usePersisted<Highlight[]>("sx.highlights", () => []);
  const [checkedHl, setCheckedHl] = usePersisted<string[]>("sx.checkedHl", () => []);
  // r13_2 per exploration round (earlier rounds kept)
  const [explorations, setExplorations] = usePersisted<Exploration[]>("sx.explorations", () => []);
  const [activeX, setActiveX] = usePersisted<string | null>("sx.activeX", () => null);
  const [focused, setFocused] = useState<string | null>(null); // r15
  const [checkedClusters, setCheckedClusters] = useState<Set<string>>(new Set()); // r18*
  // r17
  const [outline, setOutline] = usePersisted<OutlineNode>("sx.outline", O.emptyOutline);
  const [composeTarget, setComposeTarget] = useState<string>("outline-root");

  const [running, setRunning] = useState<{ current: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [relabeling, setRelabeling] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const doc = docs.find((d) => d.id === docId) ?? null;
  const docHighlights = highlights.filter((h) => h.docId === docId);
  const checkedSet = useMemo(() => new Set(checkedHl), [checkedHl]);
  const x = explorations.find((e) => e.id === activeX) ?? null;
  const focusedNode = x && focused ? O.findCluster(x.tree, focused) : undefined;
  const outlinePapers = useMemo(() => O.extractOutlinePapers(outline), [outline]); // r19 (tool_6 extract, re-run on every r17 change)
  const headings = useMemo(() => {
    const out: { id: string; text: string; depth: number }[] = [];
    const walk = (n: OutlineNode, d: number) => {
      if (n.kind !== "heading") return;
      out.push({ id: n.id, text: n.id === outline.id ? "(top level)" : n.text, depth: d });
      n.children.forEach((c) => walk(c, d + 1));
    };
    walk(outline, 0);
    return out;
  }, [outline]);

  function openDoc(d: Doc) {
    setDocs((ds) => [...ds.filter((x) => x.id !== d.id), d]);
    setDocId(d.id);
    setLoading(false);
  }

  const toggleHl = (id: string) => setCheckedHl((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  // Process 2
  async function runExplore() {
    if (!doc) return;
    const spans = docHighlights.filter((h) => checkedSet.has(h.id)); // r3
    setError(null);
    setRunning({ current: "r4", message: "Starting…" });
    try {
      await api.explore(doc, spans, (ev) => {
        if (ev.type === "step") setRunning({ current: ev.step, message: ev.message });
        else if (ev.type === "error") setError(ev.message);
        else if (ev.type === "done") {
          setExplorations((xs) => [...xs, ev.exploration]);
          setActiveX(ev.exploration.id);
          setFocused(null);
          setCheckedClusters(new Set());
        }
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRunning(null);
    }
  }

  async function regenerateLabels() {
    if (!x) return;
    setRelabeling(true);
    setError(null);
    try {
      const { tree } = await api.relabel(x);
      setExplorations((xs) => xs.map((e) => (e.id === x.id ? { ...e, tree } : e)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRelabeling(false);
    }
  }

  // Process 4: compose ticked clusters (r18*) into the outline (r17_1 -> r17_2)
  function composeChecked() {
    if (!x) return;
    const nodes = [...checkedClusters].map((id) => O.findCluster(x.tree, id)).filter(Boolean) as ClusterNode[];
    // drop nodes whose ancestor is also checked, so content isn't duplicated
    const top = nodes.filter((n) => !nodes.some((m) => m !== n && O.findCluster(m, n.id)));
    const target = headings.some((h) => h.id === composeTarget) ? composeTarget : outline.id;
    setOutline((o) => O.composeIntoOutline(o, top, x, target));
    setCheckedClusters(new Set());
  }

  const actions: OutlineActions = {
    edit: (id, t) => setOutline((o) => O.editText(o, id, t)),
    remove: (id) => setOutline((o) => O.removeNode(o, id)),
    move: (id, d) => setOutline((o) => O.move(o, id, d)),
    indent: (id) => setOutline((o) => O.indent(o, id)),
    outdent: (id) => setOutline((o) => O.outdent(o, id)),
    addHeading: (pid) => setOutline((o) => O.addHeading(o, pid)),
    reparent: (id, t) => setOutline((o) => O.reparent(o, id, t)),
    dropCluster: ({ explorationId, clusterId }, target) => {
      const ex = explorations.find((e) => e.id === explorationId);
      const node = ex && O.findCluster(ex.tree, clusterId);
      if (ex && node) setOutline((o) => O.composeIntoOutline(o, [node], ex, target));
    },
  };

  // Process 6: r19 -> [human select] r20 -> [tool_6 execute] r1_2
  async function openPaper(p: Paper) {
    setOpeningId(p.paperId);
    setError(null);
    try {
      openDoc(await api.paper(p.paperId));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setOpeningId(null);
    }
  }

  function copyOutline() {
    navigator.clipboard.writeText(O.outlineToMarkdown(outline));
  }

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Read · highlight · explore related work · build an outline</span>
        {error && (
          <div className="error banner">
            {error} <button className="link" onClick={() => setError(null)}>dismiss</button>
          </div>
        )}
      </header>
      <main>
        {/* Column 1: r1 + r2/r3 (processes 1 and 6) */}
        <section className="col reader-col">
          <div className="col-head">
            <h2>Reader</h2>
            <div className="row">
              {docs.length > 1 && (
                <select value={docId ?? ""} onChange={(e) => setDocId(e.target.value)} title="Documents you have opened">
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>{d.title.slice(0, 50)}</option>
                  ))}
                </select>
              )}
              {doc && !loading && <button onClick={() => setLoading(true)}>Open…</button>}
            </div>
          </div>
          {!doc || loading ? (
            <DocLoader onOpen={openDoc} onClose={doc ? () => setLoading(false) : undefined} />
          ) : (
            <>
              <Reader
                doc={doc}
                highlights={docHighlights}
                checked={checkedSet}
                onToggle={toggleHl}
                onAddHighlight={(h) => {
                  setHighlights((hs) => [...hs, h]);
                  setCheckedHl((c) => [...c, h.id]);
                }}
              />
              <HighlightList
                highlights={docHighlights}
                checked={checkedSet}
                onToggle={toggleHl}
                onRemove={(id) => setHighlights((hs) => hs.filter((h) => h.id !== id))}
                onExplore={runExplore}
                busy={running != null}
              />
            </>
          )}
        </section>

        {/* Column 2: r13_2, r15 -> r16, r18 (processes 2, 3, 4) */}
        <section className="col explore-col">
          <div className="col-head">
            <h2>Related work map</h2>
            {explorations.length > 0 && (
              <select value={activeX ?? ""} onChange={(e) => { setActiveX(e.target.value); setFocused(null); setCheckedClusters(new Set()); }} title="Earlier exploration rounds">
                {explorations.map((e, i) => (
                  <option key={e.id} value={e.id}>
                    #{i + 1} {e.docTitle.slice(0, 30)} — {e.spans.length} highlight{e.spans.length > 1 ? "s" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
          {running && (
            <div className="progress">
              <ol>
                {PIPELINE.map((s) => {
                  const idx = PIPELINE.findIndex((p) => p.step === running.current);
                  const i = PIPELINE.indexOf(s);
                  return (
                    <li key={s.step} className={i < idx ? "done" : i === idx ? "active" : ""}>
                      <span className="actor">{s.actor}</span> {s.label}
                    </li>
                  );
                })}
              </ol>
              <div className="muted">{running.message}</div>
            </div>
          )}
          {!running && !x && <p className="muted pad">Highlight passages in the reader and click “Explore selected” to map the related work around them.</p>}
          {!running && x && (
            <>
              <div className="x-meta">
                <div className="muted">
                  From <b>{x.docTitle}</b>: {x.spans.map((s) => `“${s.text.slice(0, 50)}${s.text.length > 50 ? "…" : ""}”`).join(", ")}
                </div>
                <div className="row">
                  <button onClick={regenerateLabels} disabled={relabeling}>{relabeling ? "Renaming…" : "Regenerate cluster names"}</button>
                  <button
                    onClick={() => {
                      setExplorations((xs) => xs.filter((e) => e.id !== x.id));
                      setActiveX(explorations.filter((e) => e.id !== x.id).at(-1)?.id ?? null);
                    }}
                  >
                    Discard map
                  </button>
                </div>
              </div>
              <div className="compose-bar">
                <button className="primary" disabled={!checkedClusters.size} onClick={composeChecked}>
                  Add {checkedClusters.size || ""} to outline
                </button>
                <label className="muted">
                  under{" "}
                  <select value={composeTarget} onChange={(e) => setComposeTarget(e.target.value)}>
                    {headings.map((h) => (
                      <option key={h.id} value={h.id}>{"  ".repeat(h.depth) + h.text.slice(0, 40)}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="split">
                <ClusterTree
                  x={x}
                  focusedId={focused}
                  checked={checkedClusters}
                  onFocus={setFocused}
                  onToggle={(id) =>
                    setCheckedClusters((s) => {
                      const n = new Set(s);
                      n.has(id) ? n.delete(id) : n.add(id);
                      return n;
                    })
                  }
                />
                {focusedNode ? <ClusterDetail x={x} node={focusedNode} /> : <p className="muted pad">Click a cluster name to read its snippets.</p>}
              </div>
            </>
          )}
        </section>

        {/* Column 3: r17 + r19 (processes 4, 5, 6) */}
        <section className="col outline-col">
          <div className="col-head">
            <h2>Outline</h2>
            <div className="row">
              <button onClick={copyOutline} disabled={!outline.children.length}>Copy as Markdown</button>
              <button onClick={() => confirm("Clear the whole outline?") && setOutline(O.emptyOutline())} disabled={!outline.children.length}>Clear</button>
            </div>
          </div>
          <Outline root={outline} actions={actions} />
          <OutlinePapers papers={outlinePapers} onOpen={openPaper} openingId={openingId} />
        </section>
      </main>
    </div>
  );
}
