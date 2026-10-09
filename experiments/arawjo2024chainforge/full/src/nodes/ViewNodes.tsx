// Vis node (value_plot_settings -> value_plot, process 9) and Inspect node (response_view, process 2)
import { useMemo } from 'react';
import { useEdges, useNodes, type NodeProps } from '@xyflow/react';
import { NodeShell, InPort, useUpdate } from './common';
import { Plot, evalKeys } from '../components/Plot';
import { ResponseInspector, defaultInspection } from '../components/ResponseInspector';
import { groupKeys, inputResponses } from '../lib/flow';

function useInput(id: string) {
  const nodes = useNodes();
  const edges = useEdges();
  return useMemo(() => inputResponses({ nodes: nodes as any, edges: edges as any }, id), [nodes, edges, id]);
}

export function VisNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const rs = useInput(id);
  const eks = evalKeys(rs);
  const keys = groupKeys(rs);
  const evalKey = eks.includes(d.evalKey) ? d.evalKey : eks[0] ?? '';
  const groupBy = keys.includes(d.groupBy) ? d.groupBy : 'LLM';
  return (
    <NodeShell id={id} data={d} kind="Vis" color="#6366f1" width={520}>
      <InPort id="responses" label="evaluated responses" />
      <div className="inline nodrag small">
        plot <select value={evalKey} onChange={(e) => update({ evalKey: e.target.value })}>{eks.map((k) => <option key={k}>{k}</option>)}</select>
        grouped by <select value={groupBy} onChange={(e) => update({ groupBy: e.target.value })}>{keys.map((k) => <option key={k}>{k}</option>)}</select>
      </div>
      {eks.length ? <Plot responses={rs} evalKey={evalKey} groupBy={groupBy} width={490} /> : <div className="muted small">Connect an evaluator that has been run.</div>}
    </NodeShell>
  );
}

export function InspectNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const rs = useInput(id);
  return (
    <NodeShell id={id} data={d} kind="Inspect" color="#64748b" width={560}>
      <InPort id="responses" label="responses" />
      <ResponseInspector compact responses={rs} settings={d.inspection ?? defaultInspection} onSettings={(inspection) => update({ inspection })} source={d.name} />
    </NodeShell>
  );
}
