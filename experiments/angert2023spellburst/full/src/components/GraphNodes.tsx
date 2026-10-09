/** Node views for the exploration graph (history). */
import { memo } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { SketchFrame } from './SketchFrame.tsx';
import type { OperatorNode, SketchNode } from '../types.ts';
import { KIND_LABEL } from '../history.ts';

export type SketchNodeData = {
  sketch: SketchNode;
  selected: boolean;
  runtimeError?: string | null;
  onRuntimeError: (id: string, err: string | null) => void;
};

export const SketchNodeView = memo(function SketchNodeView({ data }: NodeProps<Node<SketchNodeData>>) {
  const { sketch, selected, runtimeError } = data;
  const sliders = sketch.semanticMap?.length ?? 0;
  return (
    <div className={`sketch-node ${selected ? 'selected' : ''} ${sketch.status}`}>
      <Handle type="target" position={Position.Left} />
      <div className="sketch-node-title" title={sketch.title}>
        {sketch.title}
      </div>
      <div className="sketch-node-preview">
        {sketch.status === 'generating' ? (
          <div className="placeholder">
            <div className="spinner" />
            generating…
          </div>
        ) : sketch.status === 'failed' ? (
          <div className="placeholder failed">
            Generation failed
            <small>{sketch.error}</small>
            <small>Select the operator to regenerate.</small>
          </div>
        ) : (
          <SketchFrame code={sketch.code} width={200} onError={(e) => data.onRuntimeError(sketch.id, e)} />
        )}
      </div>
      <div className="sketch-node-footer">
        {sliders > 0 && <span className="badge semantic">{sliders} semantic sliders</span>}
        {runtimeError && (
          <span className="badge error" title={runtimeError}>
            runtime error
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

export type OperatorNodeData = {
  op: OperatorNode;
  selected: boolean;
  resultStatus: SketchNode['status'];
};

const ICON: Record<OperatorNode['kind'], string> = {
  modify: '✎',
  semantic: '🎚',
  duplicate: '⧉',
  branch: '⑂',
  merge: '⊕',
  extract: '◎',
  'compare-modify': '⇄',
};

export const OperatorNodeView = memo(function OperatorNodeView({ data }: NodeProps<Node<OperatorNodeData>>) {
  const { op, selected, resultStatus } = data;
  return (
    <div className={`operator-node ${op.kind} ${selected ? 'selected' : ''} ${resultStatus}`}>
      <Handle type="target" position={Position.Left} />
      <div className="operator-kind">
        <span>{ICON[op.kind]}</span> {KIND_LABEL[op.kind]}
        {resultStatus === 'generating' && <span className="spinner small" />}
      </div>
      {op.prompt && <div className="operator-prompt">{op.prompt}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
});
