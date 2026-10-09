// P1 [human modify] canvas_2 -> canvas_3: direct editing of a selected block.
import { BLOCK_KINDS, type BlockKind, type StoryBlock } from '../../shared/types.ts';
import type { CanvasApi } from '../state/canvasStore.ts';

export function BlockEditor({ block, api, onClose }: { block: StoryBlock; api: CanvasApi; onClose: () => void }) {
  return (
    <div className="editor">
      <div className="editor-row">
        <select value={block.kind} onChange={(e) => api.updateBlock(block.id, { kind: e.target.value as BlockKind })} aria-label="Block kind">
          {BLOCK_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <input
          className="editor-title"
          value={block.title}
          placeholder="Title"
          onChange={(e) => api.updateBlock(block.id, { title: e.target.value })}
        />
        <button className="ghost" title="Add a plot block linked after this one" onClick={() => api.addBlock('plot', undefined, block.id)}>
          + Linked plot
        </button>
        <button
          className="ghost danger"
          onClick={() => {
            api.removeBlocks([block.id]);
            onClose();
          }}
        >
          Delete
        </button>
      </div>
      <textarea
        value={block.text}
        rows={3}
        placeholder="What happens / who is this / what is this place?"
        onChange={(e) => api.updateBlock(block.id, { text: e.target.value })}
      />
    </div>
  );
}
