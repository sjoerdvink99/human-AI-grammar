// canvas (artifact graph): canvas_1 is the starter canvas; human expand/modify (P1) and the
// "apply inspiration" steps (P2/P3 human modify) update it. Persisted in localStorage.
import { useCallback } from 'react';
import type { BlockKind, Canvas, StoryBlock } from '../../shared/types.ts';
import { uid, usePersistentState } from './usePersistentState.ts';

export const starterCanvas = (): Canvas => ({
  blocks: [
    { id: 'b_mara', kind: 'character', title: 'Mara', text: 'A disgraced cartographer, meticulous and proud, who mapped the coast for the old duke.', x: 40, y: 40 },
    { id: 'b_tobin', kind: 'character', title: 'Tobin', text: "Mara's younger brother, a cheerful smuggler who owes money to the harbor guild.", x: 40, y: 230 },
    { id: 'b_port', kind: 'setting', title: 'Port Selvin', text: 'A fog-bound harbor town whose maps keep changing because the coastline moves at night.', x: 40, y: 420 },
    { id: 'b_open', kind: 'plot', title: 'The wrong map', text: 'A ship runs aground on a reef that is not on any of Mara\'s maps. The guild blames her.', x: 360, y: 120 },
    { id: 'b_mid', kind: 'plot', title: 'Tobin\'s offer', text: 'Tobin offers to smuggle Mara out of town in exchange for a map of the guild\'s hidden cove.', x: 680, y: 120 },
    { id: 'b_end', kind: 'plot', title: 'The cove', text: 'Mara and Tobin reach the cove and discover what is moving the coastline.', x: 1000, y: 120 },
  ],
  links: [
    { id: 'l1', source: 'b_open', target: 'b_mid' },
    { id: 'l2', source: 'b_mid', target: 'b_end' },
    { id: 'l3', source: 'b_mara', target: 'b_open' },
    { id: 'l4', source: 'b_tobin', target: 'b_mid' },
    { id: 'l5', source: 'b_port', target: 'b_open' },
  ],
});

export const emptyCanvas = (): Canvas => ({ blocks: [], links: [] });

export function useCanvas() {
  const [canvas, setCanvas] = usePersistentState<Canvas>('storycanvas.canvas', starterCanvas);

  // P1 [human expand]
  const addBlock = useCallback(
    (kind: BlockKind, init?: Partial<StoryBlock>, linkFrom?: string): string => {
      const id = uid('b');
      setCanvas((c) => {
        const from = linkFrom ? c.blocks.find((b) => b.id === linkFrom) : undefined;
        const block: StoryBlock = {
          id,
          kind,
          title: init?.title ?? `New ${kind}`,
          text: init?.text ?? '',
          x: init?.x ?? (from ? from.x + 320 : 200 + Math.random() * 300),
          y: init?.y ?? (from ? from.y + 180 : 300 + Math.random() * 200),
        };
        return {
          blocks: [...c.blocks, block],
          links: from ? [...c.links, { id: uid('l'), source: from.id, target: id }] : c.links,
        };
      });
      return id;
    },
    [setCanvas],
  );

  const addLink = useCallback(
    (source: string, target: string) =>
      setCanvas((c) =>
        source === target || c.links.some((l) => l.source === source && l.target === target)
          ? c
          : { ...c, links: [...c.links, { id: uid('l'), source, target }] },
      ),
    [setCanvas],
  );

  // P1 [human modify]
  const updateBlock = useCallback(
    (id: string, patch: Partial<StoryBlock>) =>
      setCanvas((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) })),
    [setCanvas],
  );
  const removeBlocks = useCallback(
    (ids: string[]) =>
      setCanvas((c) => ({
        blocks: c.blocks.filter((b) => !ids.includes(b.id)),
        links: c.links.filter((l) => !ids.includes(l.source) && !ids.includes(l.target)),
      })),
    [setCanvas],
  );
  const removeLinks = useCallback(
    (ids: string[]) => setCanvas((c) => ({ ...c, links: c.links.filter((l) => !ids.includes(l.id)) })),
    [setCanvas],
  );

  return { canvas, setCanvas, addBlock, addLink, updateBlock, removeBlocks, removeLinks };
}

export type CanvasApi = ReturnType<typeof useCanvas>;
