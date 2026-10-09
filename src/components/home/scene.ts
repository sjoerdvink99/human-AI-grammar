import { hasReached, type Frame } from "./story";

export interface Placement {
  x: number;
  y: number;
  scale: number;
}

export type SceneObject = "prompt" | "images" | "image" | "palette";

export const viewBox = { width: 480, height: 496 };

export const lineY = (index: number) => 40 + index * 52;

export const lineX = 128;

export const tileSize = 78;

export const imageSize = 120;

export const selectedTile = 2;

export const tileX = (index: number) => -174 + index * 90;

const composed: Record<SceneObject, Placement> = {
  prompt: { x: 240, y: 52, scale: 1 },
  images: { x: 240, y: 197, scale: 1 },
  image: { x: 138, y: 404, scale: 1 },
  palette: { x: 351, y: 404, scale: 1 },
};

const listed: Record<SceneObject, Placement> = {
  prompt: { x: 48, y: lineY(0), scale: 0.24 },
  images: { x: 48, y: lineY(2), scale: 0.22 },
  image: { x: 48, y: lineY(4), scale: 0.3 },
  palette: { x: 48, y: lineY(6), scale: 0.3 },
};

const introducedIn: Record<SceneObject, Frame> = {
  prompt: "representation",
  images: "transformation",
  image: "actors",
  palette: "state",
};

const origins: Partial<Record<SceneObject, Placement>> = {
  image: { x: composed.images.x + tileX(selectedTile) + tileSize / 2, y: composed.images.y, scale: tileSize / imageSize },
  palette: { ...composed.image, scale: 0.6 },
};

export const isVisible = (object: SceneObject, frame: Frame) => hasReached(frame, introducedIn[object]);

export function placementOf(object: SceneObject, frame: Frame): Placement {
  if (frame === "expression") return listed[object];
  return isVisible(object, frame) ? composed[object] : (origins[object] ?? composed[object]);
}

export const scenery = ["sky", "sun", "hills", "ridge", "water"] as const;

export type Scenery = (typeof scenery)[number];

export type Mood = "dawn" | "night";

export const palettes: Record<Mood, Record<Scenery, string>> = {
  dawn: { sky: "#fbdcc4", sun: "#ee7b51", hills: "#d9a5a0", ridge: "#75698c", water: "#f3bfa9" },
  night: { sky: "#25315a", sun: "#f6ecca", hills: "#465687", ridge: "#141b35", water: "#33467a" },
};

export const moodOf = (frame: Frame): Mood => (hasReached(frame, "loop") ? "night" : "dawn");
