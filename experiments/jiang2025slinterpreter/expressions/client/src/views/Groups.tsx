import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import type { KGNode } from "../../../shared/types.ts";
import { api, type EmbeddingPoint, type GroupResult } from "../api.ts";
import { Bar, GraphView, Legend, MetapathLabel } from "../components/GraphView.tsx";

const W = 520, H = 420, M = 30;

/** Process 4: embedding view of gene_features → brush a group → group paths + group interpretation. */
export function Groups({ version, nodes }: { version: number; nodes: Map<string, KGNode> }) {
  const [points, setPoints] = useState<EmbeddingPoint[]>([]);
  const [groupGenes, setGroupGenes] = useState<string[]>([]); // group_genes_1*
  const [group, setGroup] = useState<GroupResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const brushRef = useRef<SVGGElement>(null);

  useEffect(() => { api.embedding(version).then(setPoints); }, [version]);

  const x = d3.scaleLinear().domain(d3.extent(points, (p) => p.x) as [number, number]).nice().range([M, W - M]);
  const y = d3.scaleLinear().domain(d3.extent(points, (p) => p.y) as [number, number]).nice().range([H - M, M]);
  const color = d3.scaleSequential(d3.interpolateBlues).domain([-2, d3.max(points, (p) => p.predictedPairs) ?? 1]);

  useEffect(() => {
    if (!brushRef.current || !points.length) return;
    const brush = d3.brush().extent([[0, 0], [W, H]]).on("end", (ev: d3.D3BrushEvent<unknown>) => {
      if (!ev.selection) return;
      const [[x0, y0], [x1, y1]] = ev.selection as [[number, number], [number, number]];
      setGroupGenes(points.filter((p) => x(p.x) >= x0 && x(p.x) <= x1 && y(p.y) >= y0 && y(p.y) <= y1).map((p) => p.gene));
    });
    d3.select(brushRef.current).call(brush);
    return () => { d3.select(brushRef.current).on(".brush", null); };
  }, [points]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!groupGenes.length) { setGroup(null); return; }
    api.group(version, groupGenes).then((g) => { setGroup(g); setErr(null); }).catch((e) => setErr(e.message));
  }, [groupGenes, version]);

  const toggle = (g: string) => setGroupGenes((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]));
  const maxImp = Math.max(0.001, ...(group?.metapaths.map((m) => m.importance) ?? []));
  const maxShared = Math.max(0.001, ...(group?.sharedNodes.map((m) => m.weight) ?? []));

  return (
    <div className="groups">
      <section className="card col">
        <h3>Gene embedding <span className="muted small">PCA of gene_features · colour = predicted pairs in the top 100 (model v{version})</span></h3>
        <svg width={W} height={H} className="scatter">
          <g ref={brushRef} />
          {points.map((p) => (
            <g key={p.gene} transform={`translate(${x(p.x)},${y(p.y)})`} onClick={() => toggle(p.gene)} style={{ cursor: "pointer" }}>
              <circle r={6 + Math.sqrt(p.predictedPairs) * 1.5} fill={color(p.predictedPairs)} stroke={groupGenes.includes(p.gene) ? "#d0342c" : "#334"} strokeWidth={groupGenes.includes(p.gene) ? 2.5 : 0.7} />
              <text y={-9} textAnchor="middle" className="node-label">{p.gene}</text>
            </g>
          ))}
        </svg>
        <p className="muted small">Drag to brush a group of genes; click a gene to add or remove it.</p>
        <div className="chips">{groupGenes.map((g) => <span key={g} className="chip sel" onClick={() => toggle(g)}>{g} ×</span>)}</div>
        {groupGenes.length > 0 && <button className="secondary" onClick={() => setGroupGenes([])}>Clear group</button>}
      </section>

      <section className="card col">
        <h3>Group interpretation</h3>
        {err && <div className="error">{err}</div>}
        {!group && <div className="empty">Select a group of genes in the embedding.</div>}
        {group && (
          <>
            <p className="small"><b>{group.pairs.length}</b> top-100 predicted pairs involve the group; <b>{group.groupPaths.length}</b> supporting paths.</p>
            <h4>Metapaths behind the group's predictions</h4>
            <table className="compact">
              <tbody>
                {group.metapaths.slice(0, 8).map((m) => (
                  <tr key={m.metapath}><td className="small"><MetapathLabel metapath={m.metapath} /></td><td><Bar value={m.importance} max={maxImp} width={90} /></td><td className="num">{m.count}</td></tr>
                ))}
              </tbody>
            </table>
            <h4>Shared intermediate nodes</h4>
            <table className="compact">
              <tbody>
                {group.sharedNodes.map((n) => (
                  <tr key={n.node}><td>{nodes.get(n.node)?.label ?? n.node} <span className="muted small">{nodes.get(n.node)?.type}</span></td><td><Bar value={n.weight} max={maxShared} width={90} color="#2e9e6b" /></td></tr>
                ))}
              </tbody>
            </table>
            <h4>Predicted pairs</h4>
            <div className="chips">{group.pairs.slice(0, 30).map((p) => <span key={p.geneA + p.geneB} className={`chip ${p.heldOut ? "held" : ""}`}>{p.geneA}–{p.geneB} {p.score.toFixed(2)}</span>)}</div>
          </>
        )}
      </section>

      {group && group.groupPaths.length > 0 && (
        <section className="card interp">
          <h3>Group paths <span className="muted small">the 20 most important</span></h3>
          <Legend />
          <GraphView paths={group.groupPaths.slice(0, 20)} nodes={nodes} width={980} height={440} />
        </section>
      )}
    </div>
  );
}
