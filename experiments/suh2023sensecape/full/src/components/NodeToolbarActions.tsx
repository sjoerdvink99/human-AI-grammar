/** The node toolbar: Prompt (2), Explain (3, 11), Questions (4), Subtopics (5), Dive (15). */
import { NodeToolbar, Position } from '@xyflow/react';
import { useCanvasId } from '../canvasContext';
import { runPrompt, runToolbarOp, semanticDive } from '../actions';

export function NodeToolbarActions({ nodeId, disabled, isPortal }: { nodeId: string; disabled?: boolean; isPortal?: boolean }) {
  const cid = useCanvasId();
  return (
    <NodeToolbar position={Position.Top} className="node-toolbar">
      <button disabled={disabled} onClick={() => void runPrompt(cid, nodeId)} title="Use the node text as a prompt">
        Prompt
      </button>
      <button disabled={disabled} onClick={() => void runToolbarOp(cid, nodeId, 'explain')} title="Explain this content">
        Explain
      </button>
      <button disabled={disabled} onClick={() => void runToolbarOp(cid, nodeId, 'questions')} title="Generate 25 exploratory questions">
        Questions
      </button>
      <button disabled={disabled} onClick={() => void runToolbarOp(cid, nodeId, 'subtopics')} title="Generate related subtopics">
        Subtopics
      </button>
      <button
        disabled={disabled}
        onClick={() => void semanticDive(cid, nodeId)}
        title="Semantic dive: explore on a lower-level canvas (or double-click the node)"
      >
        {isPortal ? 'Open ↘' : 'Dive ↘'}
      </button>
    </NodeToolbar>
  );
}
