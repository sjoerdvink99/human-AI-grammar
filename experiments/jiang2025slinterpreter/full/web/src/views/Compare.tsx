// Process 4: embedding_view_1 -> group_genes_1* (lasso) -> group_paths_1* + group_interpretation_1
import * as d3 from 'd3';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { InterpretivePath } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { fmt, useApp } from '../state.tsx';
import { Legend, PathGraph } from './PathGraph.tsx';
import { Metapath } from './Refine.tsx';

export function Compare() {
  const { active, activeId } = useApp();
  if (!active) return <div className="empty">Run process 1 first.</div>;
  return (
    <div className="compare">
      {active.summary.parentId == null && (
        <div className="warn">You are viewing the initial model (v{activeId}). This view is meant for retrained models — refine and adopt a new version in “Refine &amp; retrain” first, or continue with v{activeId}.</div>
      )}
      <div className="grid-groups">
        <EmbeddingView />
        <GroupInterpretation />
      </div>
    </div>
  );
}

/** embedding_view_1 with lasso selection. */
function EmbeddingView() {
  const { active, activeId, boot, primaryGene, setPrimaryGene, groupGenes, setGroupGenes } = useApp();
  const [lasso, setLasso] = useState<[number, number][] | null>(null);
  const drawing = useRef(false);
  const W = 560;
  const H = 480;
  const emb = active!.embedding;
  const genes = Object.keys(emb);
  const x = useMemo(() => d3.scaleLinear().domain(d3.extent(genes, (g) => emb[g][0]) as [number, number]).nice().range([24, W - 24]), [emb]);
  const y = useMemo(() => d3.scaleLinear().domain(d3.extent(genes, (g) => emb[g][1]) as [number, number]).nice().range([H - 24, 24]), [emb]);
  const partner = useMemo(() => new Map(active!.predictions.filter((p) => p.a === primaryGene).map((p) => [p.b, p])), [active, primaryGene]);
  const color = d3.scaleSequential(d3.interpolateYlOrRd).domain([0.3, 1]);

  const svgPoint = (e: React.MouseEvent<SVGSVGElement>): [number, number] => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  return (
    <section className="card">
      <h2>Gene embedding <small>v{activeId} · PCA of GNN gene embeddings · drag to lasso</small></h2>
      <div className="row small">
        <label>
          Primary gene{' '}
          <select value={primaryGene ?? ''} onChange={(e) => setPrimaryGene(e.target.value || null)}>
            <option value="">—</option>
            {boot!.nodes.filter((n) => n.type === 'Gene').map((n) => <option key={n.id}>{n.id}</option>)}
          </select>
        </label>
        {groupGenes.length > 0 && <button onClick={() => setGroupGenes([])}>Clear selection</button>}
      </div>
      <svg
        width={W}
        height={H}
        className="scatter"
        onMouseDown={(e) => {
          drawing.current = true;
          setLasso([svgPoint(e)]);
        }}
        onMouseMove={(e) => {
          if (drawing.current) {
            const p = svgPoint(e);
            setLasso((l) => (l ? [...l, p] : [p]));
          }
        }}
        onMouseUp={() => {
          drawing.current = false;
          if (lasso && lasso.length > 2) {
            const sel = genes.filter((g) => g !== primaryGene && d3.polygonContains(lasso, [x(emb[g][0]), y(emb[g][1])]));
            setGroupGenes(sel);
          }
          setLasso(null);
        }}
      >
        {genes.map((g) => {
          const p = partner.get(g);
          const isPrimary = g === primaryGene;
          const inGroup = groupGenes.includes(g);
          return (
            <g key={g} transform={`translate(${x(emb[g][0])},${y(emb[g][1])})`}>
              <circle
                r={isPrimary ? 8 : p ? 4 + 4 * p.score : 3.5}
                fill={isPrimary ? '#111' : p ? color(p.score) : '#cfd6de'}
                stroke={inGroup ? '#1d4ed8' : '#fff'}
                strokeWidth={inGroup ? 2.5 : 1}
              >
                <title>{p ? `${g}: rank ${p.rank}, score ${fmt(p.score)} (${p.status})` : g}</title>
              </circle>
              {(isPrimary || inGroup || (p && p.rank <= 5)) && <text x={7} y={-6} className="node-label">{g}</text>}
            </g>
          );
        })}
        {lasso && <path d={`M${lasso.map((p) => p.join(',')).join('L')}Z`} className="lasso" />}
      </svg>
      <p className="hint">Colour/size = predicted SL score with the primary gene (top-20 partners); grey = not in its top 20.</p>
    </section>
  );
}

/** group_paths_1* + group_interpretation_1 */
function GroupInterpretation() {
  const { activeId, active, primaryGene, groupGenes } = useApp();
  const [paths, setPaths] = useState<Record<string, InterpretivePath[]> | null>(null);
  useEffect(() => {
    if (activeId == null || !primaryGene || groupGenes.length === 0) return setPaths(null);
    api.groupPaths(activeId, primaryGene, groupGenes).then(setPaths);
  }, [activeId, primaryGene, groupGenes]);

  const analysis = useMemo(() => {
    if (!paths) return null;
    const genes = Object.keys(paths);
    const mps = new Map<string, Record<string, number>>();
    const nodeGenes = new Map<string, Set<string>>();
    for (const g of genes)
      for (const p of paths[g]) {
        const row = mps.get(p.metapath) ?? {};
        row[g] = (row[g] ?? 0) + p.score;
        mps.set(p.metapath, row);
        for (const n of p.nodes.slice(1, -1)) {
          if (!nodeGenes.has(n)) nodeGenes.set(n, new Set());
          nodeGenes.get(n)!.add(g);
        }
      }
    const rows = [...mps.entries()].sort((a, b) => Object.keys(b[1]).length - Object.keys(a[1]).length).slice(0, 14);
    const shared = [...nodeGenes.entries()].filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size);
    const max = Math.max(...rows.flatMap(([, r]) => Object.values(r)), 1e-9);
    const combined = genes.flatMap((g) => paths[g].slice(0, 2));
    return { genes, rows, shared, max, combined };
  }, [paths]);
  const { nodeById } = useApp();

  if (!primaryGene) return <section className="card"><h2>Group comparison</h2><div className="empty">Choose a primary gene, then lasso a group of genes in the embedding.</div></section>;
  if (!groupGenes.length) return <section className="card"><h2>Group comparison</h2><div className="empty">Lasso a group of similarly ranked partner genes.</div></section>;
  if (!analysis) return <section className="card"><h2>Group comparison</h2><div className="empty">Loading…</div></section>;
  const rank = (g: string) => active!.predictions.find((p) => p.a === primaryGene && p.b === g);
  return (
    <section className="card scroll">
      <h2>{primaryGene} vs {analysis.genes.length} selected genes</h2>
      <div className="chips">
        {analysis.genes.map((g) => {
          const r = rank(g);
          return <span key={g} className="chip">{g} {r ? `#${r.rank} · ${fmt(r.score, 2)}` : '(not top 20)'}</span>;
        })}
      </div>
      <h3>Explanation metapaths per gene <small>(cell = summed path score)</small></h3>
      <div className="heatwrap">
        <table className="heat">
          <thead>
            <tr><th />{analysis.genes.map((g) => <th key={g} className="rot"><span>{g}</span></th>)}</tr>
          </thead>
          <tbody>
            {analysis.rows.map(([mp, r]) => (
              <tr key={mp}>
                <td className="mp"><Metapath mp={mp} /></td>
                {analysis.genes.map((g) => (
                  <td key={g} style={{ background: r[g] ? d3.interpolateBlues(0.15 + 0.85 * (r[g] / analysis.max)) : '#f4f5f7' }} title={r[g] ? fmt(r[g], 2) : ''} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Shared intermediate nodes</h3>
      {analysis.shared.length === 0 && <div className="empty">No intermediate node is shared by two or more genes' explanations.</div>}
      <div className="chips">
        {analysis.shared.slice(0, 20).map(([n, s]) => (
          <span key={n} className="chip" title={[...s].join(', ')}>{nodeById.get(n)?.name ?? n} · {s.size} genes</span>
        ))}
      </div>
      <h3>Top paths (2 per gene)</h3>
      <Legend />
      <PathGraph paths={analysis.combined} width={560} height={Math.max(260, analysis.genes.length * 26)} highlightNodes={new Set(analysis.shared.map(([n]) => n))} />
    </section>
  );
}
