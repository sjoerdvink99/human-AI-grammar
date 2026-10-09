/** Process 13: a group of related nodes with an editable label. */
import { NodeResizer, type NodeProps } from '@xyflow/react';
import type { GroupNode as GroupNodeT } from '../types';
import { useStore } from '../store';
import { useCanvasId } from '../canvasContext';

export function GroupNode({ id, data, selected }: NodeProps<GroupNodeT>) {
  const cid = useCanvasId();
  const update = useStore((s) => s.updateNodeData);
  const ungroup = useStore((s) => s.ungroup);
  return (
    <div className={`group-node ${selected ? 'selected' : ''}`}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={80} />
      <div className="group-header">
        <input
          className="nodrag group-label"
          value={data.label}
          onChange={(e) => update<GroupNodeT>(cid, id, (d) => ({ ...d, label: e.target.value }))}
        />
        <button className="icon-btn nodrag" title="Ungroup" onClick={() => ungroup(cid, id)}>
          ✕
        </button>
      </div>
    </div>
  );
}
