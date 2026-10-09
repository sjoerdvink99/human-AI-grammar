// P4 [tool extract]: canvas_3 + target_story_block_1 -> consistency_frame_1
// Walks plot→plot links to find the story order around the target block and collects the
// character and setting blocks relevant to it.
import type { Canvas, ConsistencyFrame, FrameBlock, StoryBlock } from '../types.ts';

const toFrame = (b: StoryBlock): FrameBlock => ({ title: b.title, kind: b.kind, text: b.text });

export function extractConsistencyFrame(canvas: Canvas, targetId: string): ConsistencyFrame {
  const byId = new Map(canvas.blocks.map((b) => [b.id, b]));
  const target = byId.get(targetId);
  if (!target) throw new Error(`Target block ${targetId} is not on the canvas`);

  const isPlot = (id: string) => byId.get(id)?.kind === 'plot';
  const plotLinks = canvas.links.filter((l) => isPlot(l.source) && isPlot(l.target));

  // breadth-first walk backwards (preceding) and forwards (following) over plot links
  const walk = (start: string, dir: 'back' | 'fwd'): StoryBlock[] => {
    const seen = new Set<string>([start]);
    const order: StoryBlock[] = [];
    let frontier = [start];
    while (frontier.length) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const l of plotLinks) {
          const other = dir === 'back' ? (l.target === id ? l.source : null) : l.source === id ? l.target : null;
          if (other && !seen.has(other)) {
            seen.add(other);
            next.push(other);
            order.push(byId.get(other)!);
          }
        }
      }
      frontier = next;
    }
    return order;
  };
  const preceding = walk(targetId, 'back').reverse(); // earliest first
  const following = walk(targetId, 'fwd');

  // characters/settings: those linked to the target or to any plot block in its storyline;
  // if none are linked, include all of them so the model still sees the cast.
  const storyIds = new Set([targetId, ...preceding.map((b) => b.id), ...following.map((b) => b.id)]);
  const linked = new Set<string>();
  for (const l of canvas.links) {
    if (storyIds.has(l.source)) linked.add(l.target);
    if (storyIds.has(l.target)) linked.add(l.source);
  }
  const pick = (kind: StoryBlock['kind']) => {
    const all = canvas.blocks.filter((b) => b.kind === kind && b.id !== targetId);
    const connected = all.filter((b) => linked.has(b.id));
    return (connected.length ? connected : all).map(toFrame);
  };

  return {
    target: toFrame(target),
    preceding: preceding.map(toFrame),
    following: following.map(toFrame),
    characters: pick('character'),
    settings: pick('setting'),
  };
}
