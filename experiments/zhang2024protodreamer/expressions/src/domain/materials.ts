import type { Category, Material } from "./types";

/** Colours used both to draw blocks and to recover colour masks from a capture. */
export const CATEGORY_COLORS: Record<Category, [number, number, number]> = {
  building: [226, 84, 70], // red
  greenery: [74, 168, 82], // green
  water: [58, 128, 220], // blue
  road: [120, 120, 128], // grey
  plaza: [240, 196, 60], // yellow
};

/** Board/table background — not a region. */
export const BACKGROUND_RGB: [number, number, number] = [246, 241, 230];

export const CATEGORY_LABELS: Record<Category, string> = {
  building: "Building",
  greenery: "Greenery",
  water: "Water",
  road: "Road / path",
  plaza: "Plaza",
};

/** One-letter codes used in the text layout map sent to models. */
export const CATEGORY_LETTER: Record<Category, string> = {
  building: "B",
  greenery: "G",
  water: "W",
  road: "R",
  plaza: "P",
};

export const CATEGORIES: Category[] = ["building", "greenery", "water", "road", "plaza"];

export function rgbCss(c: [number, number, number]): string {
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** materials_1* — the tray of physical pieces. */
export const MATERIALS: Material[] = [
  { id: "bld-1x1", category: "building", label: "Tower", w: 1, h: 1 },
  { id: "bld-2x1", category: "building", label: "Block", w: 2, h: 1 },
  { id: "bld-2x2", category: "building", label: "Hall", w: 2, h: 2 },
  { id: "grn-1x1", category: "greenery", label: "Tree", w: 1, h: 1 },
  { id: "grn-2x2", category: "greenery", label: "Lawn", w: 2, h: 2 },
  { id: "grn-3x2", category: "greenery", label: "Park", w: 3, h: 2 },
  { id: "wat-2x1", category: "water", label: "Pond", w: 2, h: 1 },
  { id: "wat-2x2", category: "water", label: "Lake", w: 2, h: 2 },
  { id: "rd-1x1", category: "road", label: "Path tile", w: 1, h: 1 },
  { id: "rd-4x1", category: "road", label: "Road strip", w: 4, h: 1 },
  { id: "plz-1x1", category: "plaza", label: "Paving", w: 1, h: 1 },
  { id: "plz-2x2", category: "plaza", label: "Square", w: 2, h: 2 },
];
