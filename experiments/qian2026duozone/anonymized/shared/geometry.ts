import type { Opening, PlacedItem, Rect, Rotation } from "./types";

export const GRID = 5;

export function snap(v: number, step = GRID): number {
  return Math.round(v / step) * step;
}

export function normalizeRotation(r: number): Rotation {
  const n = ((Math.round(r / 90) * 90) % 360 + 360) % 360;
  return n as Rotation;
}

/** Effective (rotated) width/height of an item's footprint. */
export function extent(item: Pick<PlacedItem, "width" | "depth" | "rotation">): { w: number; h: number } {
  return item.rotation % 180 === 0 ? { w: item.width, h: item.depth } : { w: item.depth, h: item.width };
}

export function itemRect(item: PlacedItem): Rect {
  const { w, h } = extent(item);
  return { x: item.x - w / 2, y: item.y - h / 2, width: w, height: h };
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 - x1 <= 0.5 || y2 - y1 <= 0.5) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Clamp an item's centre so its footprint stays inside the room. */
export function clampToRoom<T extends PlacedItem>(item: T, room: { width: number; depth: number }): T {
  const { w, h } = extent(item);
  const x = Math.min(Math.max(item.x, w / 2), Math.max(w / 2, room.width - w / 2));
  const y = Math.min(Math.max(item.y, h / 2), Math.max(h / 2, room.depth - h / 2));
  return { ...item, x, y };
}

export function wallLength(wall: Opening["wall"], room: { width: number; depth: number }): number {
  return wall === "north" || wall === "south" ? room.width : room.depth;
}

/** Door swing / window clearance area inside the room for an opening. */
export function openingClearance(o: Opening, room: { width: number; depth: number }): Rect {
  const d = o.kind === "door" ? o.width : 20;
  switch (o.wall) {
    case "north":
      return { x: o.offset, y: 0, width: o.width, height: d };
    case "south":
      return { x: o.offset, y: room.depth - d, width: o.width, height: d };
    case "west":
      return { x: 0, y: o.offset, width: d, height: o.width };
    case "east":
      return { x: room.width - d, y: o.offset, width: d, height: o.width };
  }
}
