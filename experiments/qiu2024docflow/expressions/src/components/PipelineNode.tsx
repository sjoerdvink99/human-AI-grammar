import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { KIND_INFO } from '../defaults';
import { runNode } from '../run';
import { useApp } from '../store';
import type {
  CategorizeOutput,
  EmbedOutput,
  FlowOutput,
  KeywordOutput,
  MapOutput,
  PipelineNodeData,
  RefineOutput,
  SearchOutput,
  ThresholdOutput,
} from '../types';

function summary(kind: PipelineNodeData['kind'], out: unknown, corpusRows?: number): string {
  if (kind === 'corpus') return corpusRows ? `${corpusRows} documents` : 'no corpus loaded';
  if (!out) return 'not run';
  switch (kind) {
    case 'embed': return `${(out as EmbedOutput).vectors.length} × ${(out as EmbedOutput).axes.length} embeddings`;
    case 'search': return `${(out as SearchOutput).rows.length} retrieved`;
    case 'threshold': return `${(out as ThresholdOutput).rows.length} above threshold`;
    case 'keyword': return `${(out as KeywordOutput).rows.length} matches`;
    case 'categorize': return `${(out as CategorizeOutput).names.length} categories`;
    case 'refine': return `${(out as RefineOutput).names.length} nested categories`;
    case 'map': return `${(out as MapOutput).selected.length} lassoed`;
    case 'flow': return (out as FlowOutput).flow ? `${(out as FlowOutput).rows?.length ?? 0} selected` : 'ready';
  }
}

/** One node of pipeline_1. */
export function PipelineNode({ id, data, selected }: NodeProps<Node<PipelineNodeData>>) {
  const info = KIND_INFO[data.kind];
  const out = useApp((s) => s.outputs[id]);
  const status = useApp((s) => s.status[id]);
  const corpusRows = useApp((s) => s.corpus?.rows.length);
  const question = (data.settings as { question?: string; keyword?: string }).question ?? (data.settings as { keyword?: string }).keyword;
  return (
    <div className={`pnode ${selected ? 'selected' : ''}`} style={{ borderTopColor: info.color }}>
      {info.inputs.length > 0 && <Handle type="target" position={Position.Left} />}
      <div className="pnode-title">{info.title}</div>
      <div className="pnode-design">{info.design}</div>
      {question && <div className="pnode-q">“{question.length > 40 ? question.slice(0, 40) + '…' : question}”</div>}
      <div className="pnode-foot">
        <span className={status?.error ? 'error' : 'muted'}>
          {status?.running ? <><span className="spinner" /> running</> : status?.error ? 'error' : summary(data.kind, out, corpusRows)}
        </span>
        {data.kind !== 'corpus' && (
          <button className="small nodrag" disabled={status?.running} onClick={(e) => { e.stopPropagation(); runNode(id); }}>
            ▶
          </button>
        )}
      </div>
      {data.kind !== 'flow' && data.kind !== 'keyword' && data.kind !== 'map' && (
        <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}
