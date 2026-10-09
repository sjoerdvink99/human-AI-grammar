// tool_1 — the scene engine (processes 2 and 3).
import { clampToRoom, extent, normalizeRotation, snap } from "../../shared/geometry";
import type { Opening, PlacedItem, Scene } from "../../shared/types";

/** [tool_1 translate] r13 -> r14: compose placed instances and the room shell into one scene. */
export function translateToScene(room: { width: number; depth: number; openings: Opening[] }, items: PlacedItem[]): Scene {
  return {
    room: { width: room.width, depth: room.depth },
    openings: room.openings.map((o) => ({ ...o })),
    items: items.map((i) => clampToRoom({ ...i }, room)),
  };
}

export type SceneOperation = "rotate" | "snapWall" | "alignRow" | "alignColumn" | "remove";

export const SCENE_OPERATIONS: { op: SceneOperation; label: string; hint: string }[] = [
  { op: "rotate", label: "Rotate 90°", hint: "Rotate each selected piece clockwise" },
  { op: "snapWall", label: "Snap to wall", hint: "Push each selected piece against its nearest wall, back to the wall" },
  { op: "alignRow", label: "Align row", hint: "Give selected pieces the same y (first selected)" },
  { op: "alignColumn", label: "Align column", hint: "Give selected pieces the same x (first selected)" },
  { op: "remove", label: "Remove", hint: "Delete the selected pieces" },
];

/** [tool_1 modify] r14 + r15 -> r16: apply an operation to the selected pieces. */
export function modifySelection(scene: Scene, selected: string[], op: SceneOperation): Scene {
  const sel = new Set(selected);
  const room = scene.room;
  if (op === "remove") return { ...scene, items: scene.items.filter((i) => !sel.has(i.id)) };
  const first = scene.items.find((i) => i.id === selected[0]);
  const items = scene.items.map((item) => {
    if (!sel.has(item.id)) return item;
    let next: PlacedItem = item;
    if (op === "rotate") next = { ...item, rotation: normalizeRotation(item.rotation + 90) };
    if (op === "snapWall") next = snapToNearestWall(item, room);
    if (op === "alignRow" && first) next = { ...item, y: first.y };
    if (op === "alignColumn" && first) next = { ...item, x: first.x };
    return clampToRoom(next, room);
  });
  return { ...scene, items };
}

export function snapToNearestWall(item: PlacedItem, room: { width: number; depth: number }): PlacedItem {
  const { w, h } = extent(item);
  const d = {
    north: item.y - h / 2,
    south: room.depth - (item.y + h / 2),
    west: item.x - w / 2,
    east: room.width - (item.x + w / 2),
  };
  const wall = (Object.keys(d) as (keyof typeof d)[]).reduce((a, b) => (d[a] <= d[b] ? a : b));
  // Back against the wall: the front faces into the room.
  const rotation = { north: 0, west: 270, south: 180, east: 90 }[wall] as PlacedItem["rotation"];
  const turned = { ...item, rotation };
  const e = extent(turned);
  if (wall === "north") return { ...turned, y: e.h / 2 };
  if (wall === "south") return { ...turned, y: room.depth - e.h / 2 };
  if (wall === "west") return { ...turned, x: e.w / 2 };
  return { ...turned, x: room.width - e.w / 2 };
}

/** [human modify] (process 3) r14_n -> r14_n+1: move pieces by a drag delta. */
export function moveItems(scene: Scene, ids: string[], dx: number, dy: number): Scene {
  const sel = new Set(ids);
  return {
    ...scene,
    items: scene.items.map((i) => (sel.has(i.id) ? clampToRoom({ ...i, x: snap(i.x + dx), y: snap(i.y + dy) }, scene.room) : i)),
  };
}
