// Typed representations shared by client and server.
// Names follow the design identifiers (rN) so each can be traced back to design.json.
import { z } from "zod";

/** r2 regionSelection / r30 cropSelection: a box in pixel coordinates. */
export const Box = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export type Box = z.infer<typeof Box>;

/** r4 productMask: polygon, coordinates normalized 0..1 to the source image (r1). */
export const Point = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const ProductMask = z.object({ polygon: z.array(Point).min(3).max(200) });
export type ProductMask = z.infer<typeof ProductMask>;

export const FORMATS = ["portrait 4:5", "square 1:1", "story 9:16", "landscape 16:9"] as const;
export const TONES = ["playful", "premium", "bold", "calm", "technical", "warm"] as const;

/** r5 brief (instruction record). */
export const Brief = z.object({
  productName: z.string().min(1).max(80),
  productDescription: z.string().min(1).max(600),
  audience: z.string().max(200),
  goal: z.string().max(200),
  tone: z.enum(TONES),
  format: z.enum(FORMATS),
});
export type Brief = z.infer<typeof Brief>;

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** r6/r7/r8/r28 concept (artifact record). */
export const Concept = z.object({
  title: z.string().min(1).max(80),
  keyMessage: z.string().min(1).max(240),
  visualDirection: z.string().min(1).max(400),
  mood: z.string().min(1).max(80),
  palette: z.array(Hex).min(2).max(5),
  rationale: z.string().max(300).optional(),
});
export type Concept = z.infer<typeof Concept>;

/** r27 conceptFeedback (instruction record). */
export const ConceptFeedback = z.object({
  feedback: z.string().min(1).max(500),
  keep: z.string().max(200),
  change: z.string().max(200),
});
export type ConceptFeedback = z.infer<typeof ConceptFeedback>;

/** r9 copyRequest (instruction record). */
export const CopyRequest = z.object({
  language: z.string().min(1).max(40),
  tone: z.enum(TONES),
  maxHeadlineWords: z.number().int().min(2).max(15),
  mustInclude: z.string().max(200),
  avoid: z.string().max(200),
});
export type CopyRequest = z.infer<typeof CopyRequest>;

/** r17 layout (artifact spatial). Boxes normalized 0..1 to the poster canvas. */
export const BOX_ROLES = ["product", "headline", "copy"] as const;
export const LayoutBox = z.object({
  id: z.string(),
  role: z.enum(BOX_ROLES),
  text: z.string().optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.02).max(1),
  h: z.number().min(0.02).max(1),
  align: z.enum(["left", "center", "right"]),
  color: Hex,
});
export type LayoutBox = z.infer<typeof LayoutBox>;
export const Layout = z.object({ boxes: z.array(LayoutBox).min(2).max(8) });
export type Layout = z.infer<typeof Layout>;

/** r19 styleSpec (instruction record). */
export const StyleSpec = z.object({
  style: z.enum(["flat illustration", "gradient abstract", "geometric", "studio backdrop", "nature scene", "retro"]),
  mood: z.string().max(80),
  colors: z.string().max(120),
  avoid: z.string().max(200),
});
export type StyleSpec = z.infer<typeof StyleSpec>;

export function formatSize(format: Brief["format"]): { w: number; h: number } {
  switch (format) {
    case "portrait 4:5": return { w: 800, h: 1000 };
    case "square 1:1": return { w: 900, h: 900 };
    case "story 9:16": return { w: 720, h: 1280 };
    case "landscape 16:9": return { w: 1280, h: 720 };
  }
}
