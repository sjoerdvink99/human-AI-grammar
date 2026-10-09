// process 8: flow_extent → [tool_1 compose] category_flow → Sankey → [human select] → flow_documents → export
import type { NodeProps } from '@xyflow/react';
import { sankey, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey';
import { useMemo, useState } from 'react';
import { DocTable } from '../components/DocTable';
import { NodeShell } from '../components/NodeShell';
import { composeFlow, NOT_INCLUDED, type CategoryFlow, type FlowLink, type FlowNode as FNode } from '../flow';
import { download, toCSV } from '../pipeline';
import { useStore } from '../store';
import type { CategorizerResult, FlowSettings, PNode } from '../types';
import { categoryColor } from './CategorizerNode';
import { useGraph } from './hooks';

const W = 560, H = 320;
type SN = SankeyNode<FNode, FlowLink>;
type SL = SankeyLink<FNode, FlowLink>;

export function FlowNode({ id, data }: NodeProps<PNode>) {
  const g = useGraph();
  const update = useStore((s) => s.updateSettings);
  const s = data.settings as FlowSettings;
  const [sel, setSel] = useState<string[]>([]); // flow_selection: node or link keys
  const categorizers = g.nodes.filter((n) => n.type === 'categorizer');

  const flow = useMemo(() => (s.startId && s.endId ? composeFlow(g, s.startId, s.endId) : null), [g, s.startId, s.endId]);
  const layout = useMemo(() => {
    if (!flow || 'error' in flow || !flow.links.length && !flow.nodes.length) return null;
    const gen = sankey<FNode, FlowLink>().nodeId((n) => n.key).nodeWidth(12).nodePadding(8).extent([[1, 18], [W - 1, H - 2]])
      .nodeSort((a, b) => (a.name === NOT_INCLUDED ? 1 : b.name === NOT_INCLUDED ? -1 : b.docs.length - a.docs.length));
    const nodes = flow.nodes.map((n) => ({ ...n }));
    const links = flow.links.map((l) => ({ ...l, value: l.docs.length }));
    if (!links.length) nodes.forEach((n) => ((n as any).value = n.docs.length));
    try {
      return gen({ nodes, links: links as any });
    } catch {
      return null;
    }
  }, [flow]);

  const colorOf = (n: FNode) => {
    if (n.name === NOT_INCLUDED) return '#d0d0d0';
    const f = flow as CategoryFlow;
    const r = g.nodes.find((x) => x.id === f.stages[n.stage].id)?.data.result as CategorizerResult | undefined;
    return categoryColor(r ? r.names.indexOf(n.name) : 0, n.name);
  };

  // [tool_1 select] flow_documents: union of the selected nodes / paths
  const flowDocs = useMemo(() => {
    if (!flow || 'error' in flow) return [];
    const ids = new Set<string>();
    for (const k of sel) (flow.nodes.find((n) => n.key === k) ?? flow.links.find((l) => l.key === k))?.docs.forEach((d) => ids.add(d));
    return [...ids];
  }, [flow, sel]);

  const click = (key: string, e: React.MouseEvent) =>
    setSel(e.shiftKey || e.metaKey ? (sel.includes(key) ? sel.filter((k) => k !== key) : [...sel, key]) : sel.length === 1 && sel[0] === key ? [] : [key]);

  // [tool_1 translate] exported_documents
  const exportCSV = () => {
    if (!flow || 'error' in flow || !g.corpus) return;
    const byId = new Map(g.corpus.rows.map((r) => [r.__id, r]));
    const stageCols = flow.stages.map((st) => `${st.label}: ${st.question}`);
    const rows = flowDocs.map((d) => {
      const row: Record<string, string> = { ...byId.get(d)! };
      flow.stages.forEach((st, i) => {
        const node = flow.nodes.find((n) => n.stage === i && n.docs.includes(d));
        row[stageCols[i]] = node?.name ?? '';
      });
      return row;
    });
    download('flow_documents.csv', toCSV(rows, [...g.corpus.columns, ...stageCols]), 'text/csv');
  };

  const selectedNodes = new Set(sel);
  return (
    <NodeShell id={id} type="flow" label={data.label} run={data.run} width={600}>
      <div className="row nodrag settings">
        <label>from
          <select value={s.startId} onChange={(e) => { update(id, { startId: e.target.value }); setSel([]); }}>
            <option value="">starting categorizer…</option>
            {categorizers.map((c) => <option key={c.id} value={c.id}>{c.data.label}</option>)}
          </select>
        </label>
        <label>to
          <select value={s.endId} onChange={(e) => { update(id, { endId: e.target.value }); setSel([]); }}>
            <option value="">ending categorizer…</option>
            {categorizers.map((c) => <option key={c.id} value={c.id}>{c.data.label}</option>)}
          </select>
        </label>
      </div>
      {categorizers.length < 2 && <div className="muted">Connect at least two categorizers in a chain to see how documents flow between categories.</div>}
      {flow && 'error' in flow && <div className="run error">⚠ {flow.error}</div>}
      {layout && flow && !('error' in flow) && (
        <div className="sankey nodrag">
          <svg viewBox={`0 0 ${W} ${H}`} width="100%">
            {flow.stages.map((st, i) => {
              const xs = (layout.nodes as SN[]).filter((n) => n.stage === i).map((n) => n.x0!);
              const x = xs.length ? xs[0] : 0;
              return <text key={st.id} x={i === flow.stages.length - 1 ? x + 12 : x} y={11} textAnchor={i === flow.stages.length - 1 ? 'end' : 'start'} className="stage-label">{st.label}: {st.question}</text>;
            })}
            <g fill="none">
              {(layout.links as SL[]).map((l) => (
                <path key={l.key} d={sankeyLinkHorizontal()(l as any) ?? ''} strokeWidth={Math.max(1, l.width ?? 1)}
                  stroke={colorOf(l.source as SN)} className={`flow-link ${selectedNodes.has(l.key) ? 'sel' : ''}`}
                  onClick={(e) => click(l.key, e)}>
                  <title>{(l.source as SN).name} → {(l.target as SN).name}: {l.docs.length} documents</title>
                </path>
              ))}
            </g>
            {(layout.nodes as SN[]).map((n) => {
              const last = n.stage === flow.stages.length - 1;
              return (
                <g key={n.key} onClick={(e) => click(n.key, e)} className={`flow-node ${selectedNodes.has(n.key) ? 'sel' : ''}`}>
                  <rect x={n.x0} y={n.y0} width={(n.x1 ?? 0) - (n.x0 ?? 0)} height={Math.max(1, (n.y1 ?? 0) - (n.y0 ?? 0))} fill={colorOf(n)} />
                  <text x={last ? n.x0! - 4 : n.x1! + 4} y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2 + 3} textAnchor={last ? 'end' : 'start'} className="flow-label">
                    {n.name} ({n.docs.length})
                  </text>
                  <title>{n.name}: {n.docs.length} documents</title>
                </g>
              );
            })}
          </svg>
          <div className="muted small">Click a category or a path to select its documents; shift-click to add more.</div>
        </div>
      )}
      {sel.length > 0 && (
        <>
          <div className="row nodrag">
            <span className="summary">{flowDocs.length} documents selected</span>
            <button className="btn" onClick={exportCSV}>Export CSV</button>
            <button className="btn secondary" onClick={() => setSel([])}>Clear</button>
          </div>
          <DocTable corpus={g.corpus} ids={flowDocs} maxHeight={200} />
        </>
      )}
    </NodeShell>
  );
}
