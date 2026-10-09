// tool_1 — manual layout (process 4).
import { clampToRoom, normalizeRotation, snap } from "../../shared/geometry";
import type { AssetFootprint, AssetRecord, PlacedItem } from "../../shared/types";

let counter = 0;

/** [human specify] r18 + click -> r19: place the selected library assets at a point. */
export function placeAssets(
  items: PlacedItem[],
  assets: { footprint: AssetFootprint; record: AssetRecord }[],
  at: { x: number; y: number },
  room: { width: number; depth: number },
): PlacedItem[] {
  let cursor = at.x;
  const added = assets.map(({ footprint, record }) => {
    const item: PlacedItem = {
      id: `${record.assetId}-${++counter}`,
      assetId: record.assetId,
      name: record.name,
      category: record.category,
      x: snap(cursor + footprint.width / 2),
      y: snap(at.y),
      width: footprint.width,
      depth: footprint.depth,
      rotation: 0,
      shape: footprint.shape,
      color: footprint.color,
    };
    cursor += footprint.width + 10;
    return clampToRoom(item, room);
  });
  return [...items, ...added];
}

/** r20 — a spatial gesture on one placed piece. */
export type Gesture =
  | { kind: "move"; itemId: string; dx: number; dy: number }
  | { kind: "rotate"; itemId: string; degrees: number }
  | { kind: "delete"; itemId: string };

/** [tool_1 modify] r19 + r17 + r20 -> r19 + r17: apply the gesture with grid snapping and bounds. */
export function applyGesture(items: PlacedItem[], gesture: Gesture, room: { width: number; depth: number }): PlacedItem[] {
  if (gesture.kind === "delete") return items.filter((i) => i.id !== gesture.itemId);
  return items.map((i) => {
    if (i.id !== gesture.itemId) return i;
    if (gesture.kind === "move") return clampToRoom({ ...i, x: snap(i.x + gesture.dx), y: snap(i.y + gesture.dy) }, room);
    return clampToRoom({ ...i, rotation: normalizeRotation(i.rotation + gesture.degrees) }, room);
  });
}
