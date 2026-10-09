// tool_3 — deterministic steps of process 2: evaluate, compose, execute.
import { clampToRoom, extent, GRID, normalizeRotation, snap } from "./geometry";
import type {
  Candidate,
  CandidateChoice,
  FeasibilityTable,
  LayoutPlan,
  PlacedItem,
  RoomSpec,
} from "./types";

/**
 * [tool_3 evaluate] r7 + r4 + r5 + r8 + r9 -> r10.
 * Builds a feasibility table for the pieces the model included. r4 (catalog records)
 * is consumed here: names and prices are copied into the table so later steps need not see r4.
 */
export function evaluateFeasibility(
  room: RoomSpec,
  candidates: Candidate[],
  choices: CandidateChoice[],
  prices: Map<string, number>,
): FeasibilityTable {
  const floor = room.width * room.depth;
  const byId = new Map(candidates.map((c) => [c.candidateId, c]));
  const included = choices
    .filter((c) => c.include && byId.has(c.candidateId))
    .sort((a, b) => b.score - a.score);
  const issues: string[] = [];
  let cumulative = 0;
  let cost = 0;
  const rows: (string | number)[][] = included.map((ch) => {
    const c = byId.get(ch.candidateId)!;
    // Rugs lie under other furniture, so they do not use up floor space.
    const area = c.category === "rug" ? 0 : c.width * c.depth;
    cumulative += area;
    const price = prices.get(c.assetId) ?? 0;
    cost += price;
    const fits =
      (c.width <= room.width && c.depth <= room.depth) || (c.depth <= room.width && c.width <= room.depth);
    if (!fits) issues.push(`${c.name} (${c.candidateId}) does not fit the room in any orientation.`);
    return [
      c.candidateId,
      c.name,
      c.category,
      `${c.width}×${c.depth}`,
      +(area / 10000).toFixed(2),
      +((100 * area) / floor).toFixed(1),
      fits ? "yes" : "no",
      +ch.score.toFixed(2),
      +((100 * cumulative) / floor).toFixed(1),
      price,
    ];
  });
  const totalCoverage = cumulative / floor;
  const verdict = totalCoverage <= 0.35 ? "comfortable" : totalCoverage <= 0.5 ? "tight" : "overcrowded";
  if (verdict !== "comfortable")
    issues.push(`Furniture covers ${(100 * totalCoverage).toFixed(0)}% of the floor (${verdict}).`);
  if (room.budget > 0 && cost > room.budget)
    issues.push(`Total price ${cost} exceeds the budget of ${room.budget}.`);
  return {
    columns: ["id", "piece", "category", "size cm", "area m²", "% floor", "fits", "score", "cumulative %", "price"],
    rows,
    totalCoverage,
    verdict,
    issues,
  };
}

/**
 * [tool_3 compose] r2 + r7 + r5 + r8 + r9 + r10 -> r11.
 * A fixed template that turns the current state into the layout instruction for [model assign].
 */
export function composeLayoutPrompt(
  request: string,
  room: RoomSpec,
  candidates: Candidate[],
  choices: CandidateChoice[],
  table: FeasibilityTable,
): string {
  const byId = new Map(candidates.map((c) => [c.candidateId, c]));
  const included = choices.filter((c) => c.include && byId.has(c.candidateId));
  const openings = room.openings
    .map((o) => `- ${o.kind} "${o.id}" on the ${o.wall} wall, from ${o.offset} to ${o.offset + o.width} cm along the wall`)
    .join("\n");
  const pieces = included
    .map((ch) => {
      const c = byId.get(ch.candidateId)!;
      return `- ${c.candidateId}: ${c.name} (${c.category}), ${c.width} cm wide × ${c.depth} cm deep, priority ${ch.score.toFixed(2)} — ${ch.reason}`;
    })
    .join("\n");
  const tableText = [table.columns.join(" | "), ...table.rows.map((r) => r.join(" | "))].join("\n");
  return `Arrange furniture in a ${room.roomType} seen from above.

User request: "${request}"
Style: ${room.style}

Room: ${room.width} cm wide (x, west→east) × ${room.depth} cm deep (y, north→south). Origin (0,0) is the north-west corner.
Openings (keep door swings clear: a square as deep as the door is wide, inside the room):
${openings || "- none"}
Keep walkways at least ${room.walkway} cm wide between pieces where people walk.

Pieces to place (all of them):
${pieces}

Feasibility check (${table.verdict}, ${(100 * table.totalCoverage).toFixed(0)}% floor coverage):
${tableText}
${table.issues.length ? "Issues: " + table.issues.join(" ") : ""}

Coordinates: give each piece's CENTRE (x, y) in cm. rotation is 0, 90, 180 or 270 degrees clockwise.
At rotation 0 a piece's front faces south (+y) and its width runs along x; at 90 the front faces west; at 180 north; at 270 east.
Pieces must lie fully inside the room and must not overlap, except rugs, which go under seating and tables.
Put pieces with backs against walls where sensible (e.g. a sofa at rotation 0 against the north wall has y = depth/2).
Lower-priority pieces may be squeezed to the edges, but every listed piece must get a placement.`;
}

/**
 * [tool_3 execute] r7 + r12 -> r13.
 * Instantiates the plan: snaps to the grid, normalises rotations, clamps into the room.
 */
export function executeLayoutPlan(
  room: { width: number; depth: number },
  candidates: Candidate[],
  plan: LayoutPlan,
): { items: PlacedItem[]; warnings: string[] } {
  const byId = new Map(candidates.map((c) => [c.candidateId, c]));
  const warnings: string[] = [];
  const seen = new Set<string>();
  const items: PlacedItem[] = [];
  for (const p of plan.placements) {
    const c = byId.get(p.candidateId);
    if (!c) {
      warnings.push(`Plan refers to unknown piece "${p.candidateId}"; ignored.`);
      continue;
    }
    if (seen.has(c.candidateId)) {
      warnings.push(`Piece "${c.candidateId}" placed twice; kept the first.`);
      continue;
    }
    seen.add(c.candidateId);
    const raw: PlacedItem = {
      id: c.candidateId,
      assetId: c.assetId,
      name: c.name,
      category: c.category,
      x: snap(p.x),
      y: snap(p.y),
      width: c.width,
      depth: c.depth,
      rotation: normalizeRotation(p.rotation),
      shape: c.shape,
      color: c.color,
    };
    const clamped = clampToRoom(raw, room);
    if (Math.abs(clamped.x - p.x) > GRID || Math.abs(clamped.y - p.y) > GRID) {
      const { w, h } = extent(raw);
      warnings.push(`${c.name} (${w}×${h}) was moved back inside the room.`);
    }
    items.push(clamped);
  }
  return { items, warnings };
}

/** [human specify] r6 + quantities -> r7: expand chosen assets into concrete candidate pieces. */
export function buildCandidates(
  quantities: Record<string, number>,
  footprints: Map<string, { width: number; depth: number; shape: "rect" | "round"; color: string }>,
  records: Map<string, { name: string; category: Candidate["category"] }>,
): Candidate[] {
  const out: Candidate[] = [];
  for (const [assetId, qty] of Object.entries(quantities)) {
    const f = footprints.get(assetId);
    const r = records.get(assetId);
    if (!f || !r) continue;
    for (let i = 1; i <= qty; i++) {
      out.push({
        candidateId: qty > 1 ? `${assetId}#${i}` : assetId,
        assetId,
        name: qty > 1 ? `${r.name} ${i}` : r.name,
        category: r.category,
        width: f.width,
        depth: f.depth,
        shape: f.shape,
        color: f.color,
      });
    }
  }
  return out;
}
