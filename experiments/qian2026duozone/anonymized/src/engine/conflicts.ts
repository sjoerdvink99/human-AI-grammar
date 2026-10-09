// tool_1 — conflict evaluation and resolution (process 5).
import { clampToRoom, extent, intersect, itemRect, openingClearance, snap, wallLength } from "../../shared/geometry";
import type { Conflict, Opening, PlacedItem, Rect, Zone } from "../../shared/types";

type Room = { width: number; depth: number };

const overlapsOk = (a: PlacedItem, b: PlacedItem) => a.category === "rug" || b.category === "rug";

/** [tool_1 evaluate] r19 + r17 + r21 -> r22: list conflicts; the overlay renders them. */
export function detectConflicts(room: Room, items: PlacedItem[], openings: Opening[], zones: Zone[]): Conflict[] {
  const out: Conflict[] = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    const ra = itemRect(a);
    if (ra.x < -0.5 || ra.y < -0.5 || ra.x + ra.width > room.width + 0.5 || ra.y + ra.height > room.depth + 0.5)
      out.push({ kind: "bounds", itemId: a.id, area: ra, message: `${a.name} sticks out of the room` });
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (overlapsOk(a, b)) continue;
      const r = intersect(ra, itemRect(b));
      if (r) out.push({ kind: "overlap", itemId: a.id, otherId: b.id, area: r, message: `${a.name} overlaps ${b.name}` });
    }
    if (a.category === "rug") continue;
    for (const z of zones) {
      const r = intersect(ra, z);
      if (r) out.push({ kind: "zone", itemId: a.id, otherId: z.id, area: r, message: `${a.name} is inside keep-clear zone ${z.id}` });
    }
    for (const o of openings.filter((o) => o.kind === "door")) {
      const r = intersect(ra, openingClearance(o, room));
      if (r) out.push({ kind: "door", itemId: a.id, otherId: o.id, area: r, message: `${a.name} blocks the swing of ${o.id}` });
    }
  }
  return out;
}

/** Smallest translation that moves `r` out of `obstacle`, preferring directions that stay in the room. */
function escape(r: Rect, obstacle: Rect, room: Room): { dx: number; dy: number } {
  const options = [
    { dx: obstacle.x - (r.x + r.width), dy: 0 },
    { dx: obstacle.x + obstacle.width - r.x, dy: 0 },
    { dx: 0, dy: obstacle.y - (r.y + r.height) },
    { dx: 0, dy: obstacle.y + obstacle.height - r.y },
  ];
  const inside = (o: { dx: number; dy: number }) =>
    r.x + o.dx >= 0 && r.y + o.dy >= 0 && r.x + r.width + o.dx <= room.width && r.y + r.height + o.dy <= room.depth;
  const cost = (o: { dx: number; dy: number }) => Math.abs(o.dx) + Math.abs(o.dy) + (inside(o) ? 0 : 1e6);
  return options.reduce((a, b) => (cost(a) <= cost(b) ? a : b));
}

/** Slide a door along its wall to the nearest offset whose swing is free of furniture. */
function slideDoor(o: Opening, room: Room, items: PlacedItem[]): Opening {
  const len = wallLength(o.wall, room);
  const blocked = (offset: number) => {
    const c = openingClearance({ ...o, offset }, room);
    return items.some((i) => i.category !== "rug" && intersect(itemRect(i), c));
  };
  if (!blocked(o.offset)) return o;
  for (let d = 10; d <= len; d += 10) {
    for (const off of [o.offset - d, o.offset + d]) {
      if (off >= 0 && off + o.width <= len && !blocked(off)) return { ...o, offset: off };
    }
  }
  return o;
}

/**
 * [tool_1 modify] r19_1 + r17_1 + r21_1 -> r19_2 + r17_2 + r21_1.
 * Doors are first slid along their wall to a free spot (r17 changes); remaining
 * conflicts are resolved by pushing furniture out (r19 changes). Zones stay as drawn.
 */
export function resolveConflicts(
  room: Room,
  items: PlacedItem[],
  openings: Opening[],
  zones: Zone[],
): { items: PlacedItem[]; openings: Opening[]; remaining: Conflict[] } {
  let nextOpenings = openings.map((o) => (o.kind === "door" ? slideDoor(o, room, items) : o));
  let next = items.map((i) => clampToRoom({ ...i }, room));
  for (let iter = 0; iter < 60; iter++) {
    const conflicts = detectConflicts(room, next, nextOpenings, zones);
    if (conflicts.length === 0) break;
    const c = conflicts[0];
    const idx = next.findIndex((i) => i.id === c.itemId);
    let moverIdx = idx;
    let obstacle: Rect;
    if (c.kind === "overlap") {
      // Move the smaller of the two pieces.
      const j = next.findIndex((i) => i.id === c.otherId);
      const ea = extent(next[idx]);
      const eb = extent(next[j]);
      moverIdx = ea.w * ea.h <= eb.w * eb.h ? idx : j;
      obstacle = itemRect(next[moverIdx === idx ? j : idx]);
    } else if (c.kind === "zone") {
      obstacle = zones.find((z) => z.id === c.otherId)!;
    } else if (c.kind === "door") {
      obstacle = openingClearance(nextOpenings.find((o) => o.id === c.otherId)!, room);
    } else {
      next[idx] = clampToRoom(next[idx], room);
      continue;
    }
    const mover = next[moverIdx];
    const { dx, dy } = escape(itemRect(mover), obstacle, room);
    next[moverIdx] = clampToRoom(
      { ...mover, x: snap(mover.x + dx + Math.sign(dx) * 2.5), y: snap(mover.y + dy + Math.sign(dy) * 2.5) },
      room,
    );
  }
  return { items: next, openings: nextOpenings, remaining: detectConflicts(room, next, nextOpenings, zones) };
}
