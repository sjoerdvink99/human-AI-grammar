import type { AssetFootprint, AssetRecord, Category } from "./types";

// The furniture catalog. Footprints are r3 (artifact spatial)*, metadata is r4 (artifact record)*.
// Both collections share assetId.

type Row = [string, string, Category, number, number, "rect" | "round", string[], string[], number];

const C = {
  sofa: "#c98b6b",
  seating: "#d9a441",
  table: "#8d6e63",
  bed: "#7e9cc0",
  desk: "#6d8b74",
  storage: "#a1887f",
  media: "#546e7a",
  lighting: "#f2c94c",
  rug: "#d7ccc8",
  plant: "#66bb6a",
} satisfies Record<Category, string>;

const rows: Row[] = [
  ["sofa-3", "Three-seat sofa", "sofa", 220, 92, "rect", ["modern", "scandinavian"], ["seats 3", "living"], 1200],
  ["sofa-2", "Loveseat", "sofa", 160, 85, "rect", ["modern", "industrial"], ["seats 2", "compact"], 780],
  ["sofa-l", "L-shaped sectional", "sofa", 270, 170, "rect", ["modern"], ["seats 5", "corner"], 2100],
  ["chair-arm", "Armchair", "seating", 85, 85, "rect", ["scandinavian", "classic"], ["reading", "accent"], 450],
  ["chair-lounge", "Lounge chair", "seating", 80, 90, "rect", ["mid-century"], ["reading", "accent"], 690],
  ["chair-dining", "Dining chair", "seating", 46, 52, "rect", ["scandinavian", "modern", "industrial"], ["dining"], 120],
  ["stool", "Stool", "seating", 40, 40, "round", ["industrial", "modern"], ["compact"], 60],
  ["chair-office", "Office chair", "seating", 65, 65, "round", ["modern"], ["work"], 320],
  ["table-coffee", "Coffee table", "table", 110, 60, "rect", ["scandinavian", "modern"], ["living"], 240],
  ["table-side", "Side table", "table", 45, 45, "round", ["mid-century", "classic"], ["accent"], 90],
  ["table-dining-6", "Dining table (6)", "table", 180, 90, "rect", ["industrial", "scandinavian"], ["dining", "seats 6"], 850],
  ["table-dining-4", "Round dining table (4)", "table", 110, 110, "round", ["scandinavian", "classic"], ["dining", "seats 4"], 520],
  ["bed-double", "Double bed", "bed", 160, 210, "rect", ["scandinavian", "modern"], ["sleep"], 900],
  ["bed-single", "Single bed", "bed", 100, 205, "rect", ["modern"], ["sleep", "kids"], 420],
  ["bed-king", "King bed", "bed", 200, 215, "rect", ["classic", "modern"], ["sleep"], 1400],
  ["nightstand", "Nightstand", "storage", 45, 40, "rect", ["scandinavian", "classic"], ["sleep"], 110],
  ["desk-std", "Writing desk", "desk", 140, 70, "rect", ["scandinavian", "industrial"], ["work"], 380],
  ["desk-corner", "Corner desk", "desk", 160, 120, "rect", ["modern"], ["work", "corner"], 520],
  ["bookcase", "Bookcase", "storage", 90, 35, "rect", ["classic", "scandinavian"], ["reading", "tall"], 260],
  ["wardrobe", "Wardrobe", "storage", 150, 60, "rect", ["modern", "classic"], ["sleep", "tall"], 780],
  ["dresser", "Dresser", "storage", 120, 50, "rect", ["mid-century", "classic"], ["sleep"], 540],
  ["sideboard", "Sideboard", "storage", 160, 45, "rect", ["mid-century", "industrial"], ["dining", "living"], 610],
  ["tv-stand", "TV stand", "media", 180, 40, "rect", ["modern", "scandinavian"], ["living", "media"], 330],
  ["tv-wall", "Media wall unit", "media", 240, 45, "rect", ["modern"], ["living", "media", "tall"], 990],
  ["lamp-floor", "Floor lamp", "lighting", 40, 40, "round", ["scandinavian", "mid-century"], ["reading"], 140],
  ["lamp-arc", "Arc lamp", "lighting", 50, 50, "round", ["modern", "mid-century"], ["living"], 260],
  ["rug-large", "Large rug", "rug", 240, 170, "rect", ["scandinavian", "classic"], ["living"], 380],
  ["rug-round", "Round rug", "rug", 150, 150, "round", ["mid-century", "modern"], ["accent"], 210],
  ["plant-tall", "Tall plant", "plant", 50, 50, "round", ["scandinavian", "industrial", "modern"], ["accent"], 85],
  ["plant-small", "Small plant", "plant", 30, 30, "round", ["scandinavian", "modern"], ["accent", "compact"], 35],
];

export const assetFootprints: AssetFootprint[] = rows.map(([assetId, , category, width, depth, shape]) => ({
  assetId,
  width,
  depth,
  shape,
  color: C[category],
}));

export const assetRecords: AssetRecord[] = rows.map(([assetId, name, category, , , , styles, tags, price]) => ({
  assetId,
  name,
  category,
  styles,
  tags,
  price,
}));

export const footprintById = new Map(assetFootprints.map((a) => [a.assetId, a]));
export const recordById = new Map(assetRecords.map((a) => [a.assetId, a]));

export const ROOM_TYPES = ["living room", "bedroom", "home office", "dining room", "studio"];
export const STYLES = ["scandinavian", "modern", "mid-century", "industrial", "classic"];
