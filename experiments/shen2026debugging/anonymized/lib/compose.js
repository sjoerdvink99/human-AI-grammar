// tool_3 compose: deterministically assemble the instruction record r15 from
// the brief (r4), the selected code (r10/r18) and the edited revision (r14).
export function composeRecord({ brief, baseCode, revision, regions = [], round = 1, previous = null }) {
  if (!brief?.trim()) throw new Error('brief (r4) is required');
  if (!baseCode?.trim()) throw new Error('selected code (r10) is required');
  if (!revision?.trim()) throw new Error('revision instruction (r14) is required');
  return {
    brief: brief.trim(),
    // carry forward the accumulated revisions so later rounds keep earlier intent
    revisionHistory: [...(previous?.revisionHistory ?? []), revision.trim()],
    revision: revision.trim(),
    regions: regions.map(({ x, y, w, h }) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })),
    baseCode,
    round: round + 1,
    createdAt: new Date().toISOString(),
  };
}
