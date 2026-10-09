import { useMemo, useState } from "react";
import { entityLabels } from "../shared/extract";
import { focusGraph, hubs, matchEntityInMerged, mergeGraphs, selectByHubs, type MergeKey } from "../shared/graph";
import type { ExtractedParagraph, Graph } from "../shared/types";
import { GraphView } from "./GraphView";

interface Props {
  extracted: ExtractedParagraph[]; // r5*, r6*
  graphs: Graph[]; // r8*
}

/** Processes 16–19: one diagram merged from the paragraph diagrams. */
export function MergedView({ extracted, graphs }: Props) {
  const [mergeKey, setMergeKey] = useState<MergeKey>("id"); // r57
  const [subset, setSubset] = useState<number[]>([]); // r61*
  const [subsetApplied, setSubsetApplied] = useState<number[] | null>(null);
  const [hubCount, setHubCount] = useState(0); // r59
  const [entityId, setEntityId] = useState<string | null>(null); // r63

  // Process 16 (r58_1) or, after process 18, the subset merge (r58_2).
  const merged = useMemo(() => {
    const valid = subsetApplied?.filter((i) => i < graphs.length);
    const chosen = valid && valid.length ? graphs.filter((g) => valid.includes(g.paragraph!)) : graphs; // r62*
    return mergeGraphs(chosen, mergeKey);
  }, [graphs, mergeKey, subsetApplied]);

  const labels = useMemo(() => entityLabels(extracted), [extracted]);
  const entities = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; count: number }>();
    for (const p of extracted) for (const e of p.entities) {
      const cur = seen.get(e.id);
      if (cur) cur.count++; else seen.set(e.id, { id: e.id, label: labels.get(e.id) ?? e.label, count: 1 });
    }
    return [...seen.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [extracted, labels]);

  // Process 19: r63 -> [tool match] -> r64* -> [tool modify] -> r65
  const focus = useMemo(() => {
    if (!entityId) return null;
    const rec = extracted.flatMap((p) => p.entities).find((e) => e.id === entityId);
    if (!rec) return null;
    const ids = matchEntityInMerged(merged, rec, labels);
    return ids.length ? focusGraph(merged, ids) : null;
  }, [entityId, merged, extracted, labels]);

  // Process 17: r58 + r8* + r59 -> r60*
  const hubList = useMemo(() => (hubCount ? hubs(merged, hubCount) : []), [merged, hubCount]);
  const hubGraphs = useMemo(() => (hubCount ? selectByHubs(merged, graphs, hubCount) : []), [merged, graphs, hubCount]);

  if (graphs.length === 0) return <div className="empty">Generate a response first.</div>;

  return (
    <div className="merged">
      <div className="merged-main">
        <div className="toolbar">
          <label>Merge nodes by{" "}
            <select value={mergeKey} onChange={(e) => setMergeKey(e.target.value as MergeKey)}>
              <option value="id">entity id</option>
              <option value="label">same label</option>
            </select>
          </label>
          <span className="muted">{merged.nodes.length} nodes · {merged.edges.length} links
            {subsetApplied?.length ? ` · from ¶ ${subsetApplied.map((i) => i + 1).join(", ")}` : " · all paragraphs"}</span>
          {focus && <button onClick={() => setEntityId(null)}>Clear focus</button>}
        </div>
        <GraphView graph={focus ? focus.graph : merged} highlightNodes={focus?.focus} maxHeight={620}
          onNodeClick={(id) => {
            const n = merged.nodes.find((x) => x.id === id);
            const e = entities.find((x) => x.id === id || x.label.toLowerCase() === n?.label.toLowerCase());
            if (e) setEntityId(e.id);
          }} />

        <section className="hubs">
          <div className="toolbar">
            <label>Show paragraphs that discuss the top{" "}
              <select value={hubCount} onChange={(e) => setHubCount(Number(e.target.value))}>
                <option value={0}>—</option><option value={1}>1</option><option value={3}>3</option><option value={5}>5</option>
              </select>{" "}hub concepts
            </label>
            {hubList.length > 0 && <span className="muted">hubs: {hubList.map((h) => h.label).join(", ")}</span>}
          </div>
          <div className="hub-grid">
            {hubGraphs.map((g) => (
              <div key={g.key} className="hub-item">
                <div className="muted">¶ {g.paragraph! + 1}</div>
                <GraphView graph={g} highlightNodes={g.nodes.filter((n) => hubList.some((h) => h.id === n.id || h.label.toLowerCase() === n.label.toLowerCase())).map((n) => n.id)} maxHeight={220} />
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside className="merged-side">
        <h3>Paragraphs to merge</h3>
        <div className="checklist">
          {extracted.map((p, i) => (
            <label key={i} className="check">
              <input type="checkbox" checked={subset.includes(i)}
                onChange={(e) => setSubset(e.target.checked ? [...subset, i].sort((a, b) => a - b) : subset.filter((x) => x !== i))} />
              <span><b>¶ {i + 1}</b> {p.plain.slice(0, 80)}{p.plain.length > 80 ? "…" : ""}</span>
            </label>
          ))}
        </div>
        <div className="row">
          <button disabled={subset.length === 0} onClick={() => setSubsetApplied(subset)}>Merge selected</button>
          <button onClick={() => { setSubset([]); setSubsetApplied(null); }}>Merge all</button>
        </div>

        <h3>Find entity</h3>
        <ul className="entity-list">
          {entities.map((e) => (
            <li key={e.id} className={e.id === entityId ? "active" : ""} onClick={() => setEntityId(e.id === entityId ? null : e.id)}>
              {e.label} <span className="muted">${e.id} · {e.count}×</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
