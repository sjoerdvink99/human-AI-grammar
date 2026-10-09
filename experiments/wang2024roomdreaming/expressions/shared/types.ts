import { z } from "zod";

/** room_image — artifact visual */
export interface RoomImage {
  id: string; // server-side upload id
  dataUrl: string; // for display
  width: number;
  height: number;
}

/** segmentation_map — artifact spatial */
export const SEGMENT_CATEGORIES = ["structure", "opening", "furniture", "decor", "fixture"] as const;
export const SegmentSchema = z.object({
  label: z.string().min(1).max(60),
  category: z.enum(SEGMENT_CATEGORIES),
  polygon: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(40),
});
export const SegmentationMapSchema = z.object({
  regions: z.array(SegmentSchema).min(1).max(40),
});
export type Segment = z.infer<typeof SegmentSchema>;
export type SegmentationMap = z.infer<typeof SegmentationMapSchema>;

/** depth_map — artifact spatial. 0 = nearest to camera, 1 = farthest. */
export const DEPTH_ROWS = 12;
export const DEPTH_COLS = 16;
export const DepthMapSchema = z.object({
  rows: z.literal(DEPTH_ROWS),
  cols: z.literal(DEPTH_COLS),
  grid: z.array(z.array(z.number().min(0).max(1)).length(DEPTH_COLS)).length(DEPTH_ROWS),
  vanishingPoint: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
});
export type DepthMap = z.infer<typeof DepthMapSchema>;

/** controls — instruction record */
export const STYLES = [
  "Scandinavian",
  "Japandi",
  "Mid-century modern",
  "Industrial",
  "Bohemian",
  "Minimalist",
  "Coastal",
  "Traditional",
  "Art deco",
  "Farmhouse",
] as const;
export const ROOM_TYPES = ["Living room", "Bedroom", "Kitchen", "Dining room", "Home office", "Bathroom", "Kids room", "Other"] as const;
export const BUDGETS = ["Low", "Medium", "High"] as const;

export const ControlsSchema = z.object({
  roomType: z.enum(ROOM_TYPES),
  style: z.enum(STYLES),
  palette: z.string().max(120),
  mood: z.string().max(80),
  budget: z.enum(BUDGETS),
  structureFidelity: z.number().min(0).max(1), // how strictly designs keep the room layout
  novelty: z.number().min(0).max(1), // how far new directions may stray from preferred prompts
  numDesigns: z.number().int().min(1).max(6),
});
export type Controls = z.infer<typeof ControlsSchema>;

export const DEFAULT_CONTROLS: Controls = {
  roomType: "Living room",
  style: "Scandinavian",
  palette: "warm neutrals with sage green accents",
  mood: "calm and cozy",
  budget: "Medium",
  structureFidelity: 0.8,
  novelty: 0.5,
  numDesigns: 4,
};

/** new_directions — instruction language* */
export const NewDirectionsSchema = z.object({
  directions: z.array(z.string().min(10).max(400)).min(1).max(6),
});

/** image_prompts — instruction language* */
export interface ImagePrompt {
  id: string;
  direction: string;
  text: string;
}

/** designs — artifact visual* */
export interface Design {
  id: string;
  round: number;
  prompt: ImagePrompt;
  status: "pending" | "done" | "error";
  svg?: string;
  error?: string;
}

/** liked_bookmarked — selection record */
export type Selection = Record<string, { liked: boolean; bookmarked: boolean }>;

/** One pass through model_3 expand → tool compose → model_4 generate. */
export interface Round {
  index: number; // 1-based; corresponds to the representation version
  requirements: string;
  controls: Controls;
  preferredPrompts: string[];
  directions: string[];
  imagePrompts: ImagePrompt[];
  designs: Design[];
}
