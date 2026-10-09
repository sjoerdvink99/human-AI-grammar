// The bundled local 3D model library searched by tool_4 when no Sketchfab token is set.
import type { Part, PrimitiveModel, Shape, Vec3 } from "../shared/types.ts";

export interface CatalogEntry {
  id: string;
  tags: string[];
  model: PrimitiveModel;
}

const p = (shape: Shape, position: Vec3, scale: Vec3, color: string, rotation: Vec3 = [0, 0, 0]): Part => ({
  shape, position, rotation, scale, color,
});

const WOOD = "#8b5a2b", DARKWOOD = "#5c3a1e", LEAF = "#3f8f3a", DARKLEAF = "#2d6b2a", STONE = "#8d8d8d",
  METAL = "#b8bcc2", RED = "#c8372d", WHITE = "#f2f2f2", YELLOW = "#f2c230", BLUE = "#3a6fc8", BLACK = "#222222";

function legs(w: number, d: number, h: number, t: number, color: string): Part[] {
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) =>
    p("box", [sx * (w / 2 - t / 2), h / 2, sz * (d / 2 - t / 2)], [t, h, t], color),
  );
}

export const CATALOG: CatalogEntry[] = [
  { id: "pine-tree", tags: ["tree", "pine", "fir", "conifer", "christmas", "forest", "plant", "snow"], model: { name: "pine tree", parts: [
    p("cylinder", [0, 0.4, 0], [0.25, 0.8, 0.25], DARKWOOD), p("cone", [0, 1.2, 0], [1.6, 1.2, 1.6], DARKLEAF),
    p("cone", [0, 1.9, 0], [1.2, 1.0, 1.2], LEAF), p("cone", [0, 2.5, 0], [0.8, 0.8, 0.8], LEAF)] } },
  { id: "oak-tree", tags: ["tree", "oak", "deciduous", "forest", "plant", "park"], model: { name: "oak tree", parts: [
    p("cylinder", [0, 0.8, 0], [0.35, 1.6, 0.35], WOOD), p("sphere", [0, 2.2, 0], [1.8, 1.5, 1.8], LEAF),
    p("sphere", [0.6, 1.9, 0.3], [1.0, 0.9, 1.0], DARKLEAF), p("sphere", [-0.5, 2.0, -0.3], [1.1, 0.9, 1.1], DARKLEAF)] } },
  { id: "palm-tree", tags: ["tree", "palm", "beach", "tropical", "coconut", "plant", "island"], model: { name: "palm tree", parts: [
    p("cylinder", [0, 1.2, 0], [0.22, 2.4, 0.22], "#a07848", [0, 0, 0.08]),
    ...[0, 1, 2, 3, 4].map((i) => p("box", [Math.cos(i * 1.256) * 0.7, 2.35, Math.sin(i * 1.256) * 0.7], [1.5, 0.06, 0.35], LEAF, [0, -i * 1.256, -0.35])),
    p("sphere", [0.12, 2.25, 0.1], [0.2, 0.2, 0.2], "#6b4a20"), p("sphere", [-0.1, 2.25, 0.05], [0.2, 0.2, 0.2], "#6b4a20")] } },
  { id: "cactus", tags: ["cactus", "desert", "plant", "succulent", "saguaro"], model: { name: "cactus", parts: [
    p("cylinder", [0, 0.9, 0], [0.45, 1.8, 0.45], "#4a9a4a"), p("sphere", [0, 1.8, 0], [0.45, 0.4, 0.45], "#4a9a4a"),
    p("cylinder", [0.45, 0.9, 0], [0.3, 0.2, 0.3], "#4a9a4a", [0, 0, Math.PI / 2]), p("cylinder", [0.6, 1.2, 0], [0.28, 0.7, 0.28], "#4a9a4a"),
    p("cylinder", [-0.42, 0.7, 0], [0.3, 0.2, 0.3], "#4a9a4a", [0, 0, Math.PI / 2]), p("cylinder", [-0.55, 0.95, 0], [0.26, 0.55, 0.26], "#4a9a4a")] } },
  { id: "rock", tags: ["rock", "stone", "boulder", "desert", "mountain", "cliff"], model: { name: "rock", parts: [
    p("sphere", [0, 0.35, 0], [1.2, 0.8, 1.0], STONE), p("sphere", [0.45, 0.25, 0.2], [0.7, 0.5, 0.6], "#7a7a7a"),
    p("sphere", [-0.4, 0.2, -0.2], [0.6, 0.4, 0.6], "#9a9a9a")] } },
  { id: "flower", tags: ["flower", "plant", "garden", "daisy", "blossom", "pot"], model: { name: "flower in pot", parts: [
    p("cylinder", [0, 0.15, 0], [0.35, 0.3, 0.35], "#b5562d"), p("cylinder", [0, 0.5, 0], [0.04, 0.5, 0.04], LEAF),
    p("sphere", [0, 0.8, 0], [0.12, 0.12, 0.12], YELLOW),
    ...[0, 1, 2, 3, 4, 5].map((i) => p("sphere", [Math.cos(i * 1.047) * 0.12, 0.8, Math.sin(i * 1.047) * 0.12 + 0.01], [0.14, 0.05, 0.14], WHITE))] } },
  { id: "mushroom", tags: ["mushroom", "toadstool", "fungus", "forest", "fantasy"], model: { name: "mushroom", parts: [
    p("cylinder", [0, 0.25, 0], [0.25, 0.5, 0.25], "#efe6d2"), p("sphere", [0, 0.5, 0], [0.8, 0.45, 0.8], RED),
    p("sphere", [0.2, 0.65, 0.15], [0.1, 0.06, 0.1], WHITE), p("sphere", [-0.15, 0.68, -0.1], [0.1, 0.06, 0.1], WHITE)] } },
  { id: "wooden-chair", tags: ["chair", "seat", "wooden", "furniture", "room", "kitchen"], model: { name: "wooden chair", parts: [
    ...legs(0.45, 0.45, 0.45, 0.05, WOOD), p("box", [0, 0.47, 0], [0.48, 0.05, 0.48], WOOD),
    p("box", [0, 0.75, -0.215], [0.48, 0.5, 0.05], WOOD)] } },
  { id: "table", tags: ["table", "desk", "dining", "furniture", "room", "kitchen", "wooden"], model: { name: "table", parts: [
    ...legs(1.4, 0.8, 0.72, 0.07, DARKWOOD), p("box", [0, 0.75, 0], [1.5, 0.06, 0.9], WOOD)] } },
  { id: "sofa", tags: ["sofa", "couch", "furniture", "room", "living", "seat"], model: { name: "sofa", parts: [
    p("box", [0, 0.25, 0], [1.8, 0.3, 0.8], BLUE), p("box", [0, 0.6, -0.32], [1.8, 0.6, 0.16], BLUE),
    p("box", [-0.85, 0.45, 0], [0.14, 0.4, 0.8], "#2f5aa5"), p("box", [0.85, 0.45, 0], [0.14, 0.4, 0.8], "#2f5aa5"),
    p("box", [0, 0.05, 0], [1.7, 0.1, 0.7], BLACK)] } },
  { id: "lamp", tags: ["lamp", "light", "floor lamp", "furniture", "room"], model: { name: "floor lamp", parts: [
    p("cylinder", [0, 0.02, 0], [0.35, 0.04, 0.35], BLACK), p("cylinder", [0, 0.8, 0], [0.04, 1.6, 0.04], METAL),
    p("cone", [0, 1.6, 0], [0.5, 0.35, 0.5], "#f5e6b8")] } },
  { id: "bookshelf", tags: ["bookshelf", "shelf", "books", "furniture", "room", "library"], model: { name: "bookshelf", parts: [
    p("box", [0, 0.9, -0.15], [1.0, 1.8, 0.04], WOOD), p("box", [-0.48, 0.9, 0], [0.04, 1.8, 0.32], WOOD), p("box", [0.48, 0.9, 0], [0.04, 1.8, 0.32], WOOD),
    ...[0.02, 0.6, 1.2, 1.78].map((y) => p("box", [0, y, 0], [1.0, 0.04, 0.32], WOOD)),
    ...[0, 1, 2].flatMap((r) => [-0.3, -0.15, 0, 0.18, 0.32].map((x, i) =>
      p("box", [x, 0.04 + r * 0.6 + 0.2, 0], [0.1, 0.36, 0.24], [RED, BLUE, YELLOW, LEAF, "#7d4fa0"][(i + r) % 5])))] } },
  { id: "bench", tags: ["bench", "park", "seat", "city", "wooden", "outdoor"], model: { name: "park bench", parts: [
    p("box", [0, 0.45, 0], [1.6, 0.05, 0.45], WOOD), p("box", [0, 0.75, -0.22], [1.6, 0.3, 0.04], WOOD),
    p("box", [-0.7, 0.22, 0], [0.06, 0.45, 0.4], BLACK), p("box", [0.7, 0.22, 0], [0.06, 0.45, 0.4], BLACK)] } },
  { id: "street-lamp", tags: ["street lamp", "lamp", "lamppost", "light", "city", "street", "road"], model: { name: "street lamp", parts: [
    p("cylinder", [0, 1.5, 0], [0.12, 3.0, 0.12], "#333a40"), p("box", [0.3, 3.0, 0], [0.7, 0.06, 0.08], "#333a40"),
    p("cone", [0.6, 2.9, 0], [0.35, 0.2, 0.35], "#333a40"), p("sphere", [0.6, 2.82, 0], [0.18, 0.12, 0.18], "#fff2a8")] } },
  { id: "car", tags: ["car", "vehicle", "automobile", "city", "road", "street"], model: { name: "car", parts: [
    p("box", [0, 0.45, 0], [1.8, 0.45, 3.8], RED), p("box", [0, 0.85, -0.2], [1.6, 0.45, 2.0], "#a8d4f0"),
    p("box", [0, 1.08, -0.2], [1.6, 0.05, 2.0], RED),
    ...[[-0.9, 1.2], [0.9, 1.2], [-0.9, -1.2], [0.9, -1.2]].map(([x, z]) => p("cylinder", [x, 0.33, z], [0.65, 0.25, 0.65], BLACK, [0, 0, Math.PI / 2]))] } },
  { id: "house", tags: ["house", "home", "building", "cottage", "city", "village", "hut"], model: { name: "house", parts: [
    p("box", [0, 1.25, 0], [4, 2.5, 4], "#e8d8b8"), p("cone", [0, 3.3, 0], [6.2, 1.6, 6.2], "#9b3b2b", [0, Math.PI / 4, 0]),
    p("box", [0, 0.9, 2.01], [0.9, 1.8, 0.05], DARKWOOD), p("box", [-1.2, 1.6, 2.01], [0.8, 0.7, 0.05], "#a8d4f0"),
    p("box", [1.2, 1.6, 2.01], [0.8, 0.7, 0.05], "#a8d4f0")] } },
  { id: "tent", tags: ["tent", "camping", "camp", "forest", "outdoor"], model: { name: "tent", parts: [
    p("cone", [0, 0.8, 0], [2.4, 1.6, 2.4], "#e07b2a", [0, Math.PI / 4, 0]), p("cone", [0, 0.5, 0.55], [0.8, 1.0, 0.1], "#5a3010", [0, 0, 0])] } },
  { id: "campfire", tags: ["campfire", "fire", "bonfire", "camp", "forest", "logs"], model: { name: "campfire", parts: [
    p("cylinder", [0, 0.08, 0], [0.15, 0.9, 0.15], WOOD, [Math.PI / 2, 0, 0.5]), p("cylinder", [0, 0.08, 0], [0.15, 0.9, 0.15], WOOD, [Math.PI / 2, 0, -0.5]),
    p("cylinder", [0, 0.16, 0], [0.15, 0.9, 0.15], DARKWOOD, [0, 0, Math.PI / 2]),
    p("cone", [0, 0.45, 0], [0.45, 0.7, 0.45], "#ff7a1a"), p("cone", [0, 0.4, 0], [0.25, 0.45, 0.25], "#ffd23a"),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => p("sphere", [Math.cos(i * 0.785) * 0.55, 0.06, Math.sin(i * 0.785) * 0.55], [0.18, 0.14, 0.18], STONE))] } },
  { id: "barrel", tags: ["barrel", "cask", "keg", "container", "wooden"], model: { name: "barrel", parts: [
    p("cylinder", [0, 0.45, 0], [0.6, 0.9, 0.6], WOOD), p("cylinder", [0, 0.45, 0], [0.66, 0.5, 0.66], WOOD),
    p("torus", [0, 0.15, 0], [0.64, 0.64, 0.5], METAL, [Math.PI / 2, 0, 0]), p("torus", [0, 0.75, 0], [0.64, 0.64, 0.5], METAL, [Math.PI / 2, 0, 0])] } },
  { id: "crate", tags: ["crate", "box", "wooden", "container", "cargo"], model: { name: "wooden crate", parts: [
    p("box", [0, 0.4, 0], [0.8, 0.8, 0.8], "#b3854f"), p("box", [0, 0.4, 0.41], [0.12, 1.05, 0.02], DARKWOOD, [0, 0, Math.PI / 4]),
    p("box", [0, 0.4, 0.41], [0.82, 0.1, 0.02], DARKWOOD)] } },
  { id: "snowman", tags: ["snowman", "snow", "winter", "christmas"], model: { name: "snowman", parts: [
    p("sphere", [0, 0.45, 0], [0.9, 0.9, 0.9], WHITE), p("sphere", [0, 1.1, 0], [0.65, 0.65, 0.65], WHITE),
    p("sphere", [0, 1.6, 0], [0.45, 0.45, 0.45], WHITE), p("cone", [0, 1.6, 0.3], [0.08, 0.3, 0.08], "#ff8a1a", [Math.PI / 2, 0, 0]),
    p("cylinder", [0, 1.85, 0], [0.4, 0.04, 0.4], BLACK), p("cylinder", [0, 2.0, 0], [0.26, 0.3, 0.26], BLACK)] } },
  { id: "rocket", tags: ["rocket", "spaceship", "space", "ship", "shuttle"], model: { name: "rocket", parts: [
    p("cylinder", [0, 1.5, 0], [0.8, 2.4, 0.8], WHITE), p("cone", [0, 3.1, 0], [0.8, 0.8, 0.8], RED),
    p("sphere", [0, 2.0, 0.38], [0.3, 0.3, 0.1], "#6fb7e8"),
    ...[0, 1, 2].map((i) => p("box", [Math.cos(i * 2.094) * 0.5, 0.5, Math.sin(i * 2.094) * 0.5], [0.06, 0.8, 0.5], RED, [0, -i * 2.094 + Math.PI / 2, 0])),
    p("cone", [0, 0.2, 0], [0.5, 0.4, 0.5], "#555555", [Math.PI, 0, 0])] } },
  { id: "planet", tags: ["planet", "saturn", "space", "ring", "moon"], model: { name: "ringed planet", parts: [
    p("sphere", [0, 1.5, 0], [2, 2, 2], "#d9a85b"), p("torus", [0, 1.5, 0], [3.4, 3.4, 0.3], "#c9b38a", [Math.PI / 2 - 0.4, 0, 0])] } },
  { id: "robot", tags: ["robot", "android", "machine", "space", "toy"], model: { name: "robot", parts: [
    p("box", [0, 0.95, 0], [0.7, 0.8, 0.45], METAL), p("box", [0, 1.6, 0], [0.5, 0.4, 0.4], METAL),
    p("sphere", [-0.12, 1.65, 0.2], [0.1, 0.1, 0.05], "#33ccff"), p("sphere", [0.12, 1.65, 0.2], [0.1, 0.1, 0.05], "#33ccff"),
    p("cylinder", [0, 1.9, 0], [0.03, 0.2, 0.03], BLACK), p("sphere", [0, 2.02, 0], [0.08, 0.08, 0.08], RED),
    p("box", [-0.17, 0.3, 0], [0.18, 0.6, 0.2], "#8a8f96"), p("box", [0.17, 0.3, 0], [0.18, 0.6, 0.2], "#8a8f96"),
    p("box", [-0.45, 1.0, 0], [0.14, 0.65, 0.16], "#8a8f96"), p("box", [0.45, 1.0, 0], [0.14, 0.65, 0.16], "#8a8f96")] } },
  { id: "umbrella", tags: ["umbrella", "parasol", "beach", "shade", "sun"], model: { name: "beach umbrella", parts: [
    p("cylinder", [0, 1.1, 0], [0.05, 2.2, 0.05], WHITE), p("cone", [0, 2.1, 0], [2.2, 0.5, 2.2], "#e8463a")] } },
  { id: "deck-chair", tags: ["deck chair", "lounger", "chair", "beach", "sun", "seat"], model: { name: "beach lounger", parts: [
    p("box", [0, 0.3, 0.2], [0.6, 0.05, 1.2], "#3aa6c8"), p("box", [0, 0.55, -0.5], [0.6, 0.05, 0.7], "#3aa6c8", [-0.8, 0, 0]),
    ...legs(0.6, 1.2, 0.3, 0.04, WHITE).map((l) => ({ ...l, position: [l.position[0], l.position[1], l.position[2] + 0.2] as Vec3 }))] } },
  { id: "boat", tags: ["boat", "sailboat", "ship", "beach", "sea", "water"], model: { name: "sailboat", parts: [
    p("box", [0, 0.25, 0], [1.0, 0.5, 3.0], WOOD), p("cone", [0, 0.25, 1.7], [1.0, 0.6, 0.5], WOOD, [Math.PI / 2, 0, 0]),
    p("cylinder", [0, 1.8, 0], [0.08, 3.0, 0.08], DARKWOOD), p("cone", [0, 1.9, -0.4], [0.05, 2.4, 1.6], WHITE)] } },
  { id: "snowy-pine", tags: ["tree", "pine", "snow", "winter", "christmas"], model: { name: "snowy pine tree", parts: [
    p("cylinder", [0, 0.4, 0], [0.25, 0.8, 0.25], DARKWOOD), p("cone", [0, 1.2, 0], [1.6, 1.2, 1.6], DARKLEAF),
    p("cone", [0, 1.45, 0], [1.1, 0.6, 1.1], WHITE), p("cone", [0, 2.1, 0], [1.1, 1.0, 1.1], DARKLEAF), p("cone", [0, 2.35, 0], [0.7, 0.45, 0.7], WHITE)] } },
  { id: "well", tags: ["well", "water", "stone", "village", "medieval"], model: { name: "stone well", parts: [
    p("cylinder", [0, 0.4, 0], [1.2, 0.8, 1.2], STONE), p("cylinder", [0, 0.79, 0], [0.95, 0.02, 0.95], "#2a4f7a"),
    p("box", [-0.55, 1.2, 0], [0.1, 1.0, 0.1], WOOD), p("box", [0.55, 1.2, 0], [0.1, 1.0, 0.1], WOOD),
    p("cone", [0, 1.95, 0], [1.6, 0.6, 1.6], "#9b3b2b", [0, Math.PI / 4, 0])] } },
];
