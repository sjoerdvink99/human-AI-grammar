// [tool extract] canvas_3 + target_story_block_1 → consistency_frame_1
// Consistency-relation analysis over the canvas graph:
//  - internal (vertical) links connect a storyline block to the worldbuilding it must obey;
//  - temporal (horizontal) links run from an earlier storyline block to a later one.

export function validateCanvas(canvas) {
  if (!canvas || !Array.isArray(canvas.blocks) || !Array.isArray(canvas.links)) {
    throw new Error('canvas must have blocks[] and links[]');
  }
  const ids = new Set(canvas.blocks.map((b) => b.id));
  for (const b of canvas.blocks) {
    if (!['world', 'story'].includes(b.kind)) throw new Error(`block ${b.id} has invalid kind`);
  }
  for (const l of canvas.links) {
    if (!ids.has(l.from) || !ids.has(l.to)) throw new Error(`link ${l.id} refers to a missing block`);
    if (!['internal', 'temporal'].includes(l.type)) throw new Error(`link ${l.id} has invalid type`);
  }
  return canvas;
}

const brief = (b) => ({ id: b.id, title: b.title || '', text: b.text || '', tags: b.tags || [] });

export function extractConsistencyFrame(canvas, targetId) {
  validateCanvas(canvas);
  const byId = new Map(canvas.blocks.map((b) => [b.id, b]));
  const target = byId.get(targetId);
  if (!target) throw new Error('target story block not found');
  if (target.kind !== 'story') throw new Error('target must be a storyline block');

  const internal = canvas.links.filter((l) => l.type === 'internal');
  const temporal = canvas.links.filter((l) => l.type === 'temporal');

  // Worldbuilding: world blocks internally linked to the target, then world blocks
  // internally linked to those (worldbuilding that constrains worldbuilding).
  const world = new Map();
  const queue = [];
  for (const l of internal) {
    const other = l.from === targetId ? l.to : l.to === targetId ? l.from : null;
    if (other && byId.get(other)?.kind === 'world' && !world.has(other)) {
      world.set(other, { ...brief(byId.get(other)), relation: l.tag || '', depth: 1 });
      queue.push(other);
    }
  }
  while (queue.length) {
    const cur = queue.shift();
    if (world.get(cur).depth >= 2) continue;
    for (const l of internal) {
      const other = l.from === cur ? l.to : l.to === cur ? l.from : null;
      if (other && byId.get(other)?.kind === 'world' && !world.has(other)) {
        world.set(other, { ...brief(byId.get(other)), relation: l.tag || '', depth: 2, via: cur });
        queue.push(other);
      }
    }
  }

  const walk = (dir) => {
    const seen = new Set([targetId]);
    const out = [];
    let frontier = [targetId];
    let distance = 0;
    while (frontier.length) {
      distance += 1;
      const next = [];
      for (const cur of frontier) {
        for (const l of temporal) {
          const other = dir === 'back' ? (l.to === cur ? l.from : null) : (l.from === cur ? l.to : null);
          if (other && !seen.has(other) && byId.get(other)?.kind === 'story') {
            seen.add(other);
            out.push({ ...brief(byId.get(other)), relation: l.tag || '', distance });
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    return out;
  };

  // preceding: chronological order (farthest first); following: nearest first.
  const preceding = walk('back').sort((a, b) => b.distance - a.distance);
  const following = walk('forward').sort((a, b) => a.distance - b.distance);

  return {
    target: brief(target),
    worldbuilding: [...world.values()],
    preceding,
    following,
  };
}
