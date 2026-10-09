// Types named after the design identifiers (r1..r10). See PLAN.md / README.md.

export const STYLES = ['flat illustration', 'line art', 'geometric', 'watercolor-like', 'pixel art', 'isometric'] as const;
export const ASPECTS = ['1:1', '4:3', '3:4', '16:9'] as const;
export const PALETTES = ['any', 'warm', 'cool', 'pastel', 'monochrome', 'vibrant'] as const;

export type Style = (typeof STYLES)[number];
export type Aspect = (typeof ASPECTS)[number];
export type Palette = (typeof PALETTES)[number];

/** r2: instruction record — generation settings. */
export interface GenerationSettings {
  style: Style;
  aspectRatio: Aspect;
  palette: Palette;
  /** number of candidates in r3* (1–6) */
  count: number;
}

/** visual artifact (r3 items, r4, r5, r8) — an SVG image. */
export interface ImageArtifact {
  id: string;
  svg: string;
  title: string;
  width: number;
  height: number;
}

/** r9: selection spatial — rectangle in the image's viewBox coordinates. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GenerateRequest {
  prompt: string; // r1
  settings: GenerationSettings; // r2
}
export interface GenerateResponse {
  candidates: ImageArtifact[]; // r3*
  errors: string[];
}

export interface ReferenceRequest {
  reference: ImageArtifact; // r5
  prompt: string; // r6
  strength: number; // r7, 0..1
}
export interface ReferenceResponse {
  result: ImageArtifact; // r8
}

export interface EditRequest {
  image: ImageArtifact; // r8 (current version)
  region: Region; // r9
  instruction: string; // r10
}
export interface EditResponse {
  result: ImageArtifact; // r8 (next version)
}

export const ASPECT_SIZE: Record<Aspect, [number, number]> = {
  '1:1': [512, 512],
  '4:3': [640, 480],
  '3:4': [480, 640],
  '16:9': [768, 432],
};

export function validateSettings(s: unknown): GenerationSettings {
  const o = (s ?? {}) as Record<string, unknown>;
  if (!STYLES.includes(o.style as Style)) throw new Error(`invalid style: ${String(o.style)}`);
  if (!ASPECTS.includes(o.aspectRatio as Aspect)) throw new Error(`invalid aspectRatio: ${String(o.aspectRatio)}`);
  if (!PALETTES.includes(o.palette as Palette)) throw new Error(`invalid palette: ${String(o.palette)}`);
  const count = Number(o.count);
  if (!Number.isInteger(count) || count < 1 || count > 6) throw new Error('count must be an integer 1–6');
  return { style: o.style as Style, aspectRatio: o.aspectRatio as Aspect, palette: o.palette as Palette, count };
}

export function validateRegion(r: unknown, img: { width: number; height: number }): Region {
  const o = (r ?? {}) as Record<string, unknown>;
  const [x, y, width, height] = [o.x, o.y, o.width, o.height].map(Number);
  if (![x, y, width, height].every(Number.isFinite)) throw new Error('region must have numeric x, y, width, height');
  if (width < 1 || height < 1) throw new Error('region is empty');
  if (x < 0 || y < 0 || x + width > img.width + 0.5 || y + height > img.height + 0.5)
    throw new Error('region lies outside the image');
  return { x, y, width, height };
}
