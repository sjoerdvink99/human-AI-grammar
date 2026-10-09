// P2/P3 [human modify] → canvas_2: write a chosen inspiration back into the canvas.
import type { StoryBlock } from '../../shared/types.ts';
import type { AppliedRecord, ApplyMode } from '../components/common.tsx';
import type { CanvasApi } from './canvasStore.ts';

export function applyInspiration(api: CanvasApi, target: StoryBlock, title: string, text: string, mode: ApplyMode): AppliedRecord {
  if (mode === 'replace') {
    api.updateBlock(target.id, { text });
    return { mode, blockId: target.id, prevText: target.text };
  }
  if (mode === 'append') {
    api.updateBlock(target.id, { text: target.text ? `${target.text}\n\n${text}` : text });
    return { mode, blockId: target.id, prevText: target.text };
  }
  const id = api.addBlock(target.kind, { title, text }, target.id);
  return { mode, blockId: id };
}

export function revertInspiration(api: CanvasApi, rec: AppliedRecord) {
  if (rec.prevText !== undefined) api.updateBlock(rec.blockId, { text: rec.prevText });
}
