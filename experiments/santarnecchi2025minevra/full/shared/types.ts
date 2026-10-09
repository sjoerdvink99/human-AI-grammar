// Shared types — named after the design's representation identifiers (without version).
import { z } from 'zod';

/** environment: the type of virtual environment the user is in (artifact categorical). */
export const ENVIRONMENTS = {
  living_room: { label: 'Living room', style: 'cozy modern home interior', libraryBoost: ['furniture', 'decorative', 'interior', 'home', 'seating', 'table', 'lighting'] },
  office: { label: 'Office', style: 'clean contemporary office', libraryBoost: ['office', 'furniture', 'electronics', 'table', 'seating', 'shelf'] },
  forest: { label: 'Forest', style: 'natural woodland, rustic and organic', libraryBoost: ['nature', 'plants', 'rock', 'tree', 'wood', 'natural', 'rustic', 'outdoor'] },
  beach: { label: 'Beach', style: 'sunny tropical beach, weathered by sun and salt', libraryBoost: ['outdoor', 'nature', 'rock', 'wood', 'tropical', 'sand'] },
  space_station: { label: 'Space station', style: 'futuristic sci-fi space station, metallic', libraryBoost: ['industrial', 'metal', 'electronics', 'props', 'sci-fi', 'modern'] },
  medieval_castle: { label: 'Medieval castle', style: 'medieval castle hall, stone and dark wood', libraryBoost: ['medieval', 'vintage', 'antique', 'wood', 'stone', 'old', 'classic', 'gothic'] },
} as const;
export type EnvironmentId = keyof typeof ENVIRONMENTS;
export const EnvironmentIdSchema = z.enum(Object.keys(ENVIRONMENTS) as [EnvironmentId, ...EnvironmentId[]]);

/** Summary of vr_scene sent to the server (the server never needs the full three.js scene). */
export const SceneSummarySchema = z.object({
  objects: z.array(z.object({ name: z.string(), origin: z.enum(['genai', 'library']) })).max(200),
});
export type SceneSummary = z.infer<typeof SceneSummarySchema>;

/** prompt + environment + vr_scene → tool_1 compose. */
export const ComposeRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(300),
  environment: EnvironmentIdSchema,
  vrScene: SceneSummarySchema,
});
export type ComposeRequest = z.infer<typeof ComposeRequestSchema>;

/** search_query: context-aware query for the online 3D model library. */
export interface SearchQuery {
  text: string;
  terms: string[];
  boosts: string[];
}

/** images / image: candidate SVG images. */
export interface CandidateImage {
  id: string;
  svg: string;
}

/** generated_model: primitive-based 3D model (output of model_2). */
export const PrimitivePartSchema = z.object({
  shape: z.enum(['box', 'sphere', 'cylinder', 'cone', 'torus', 'capsule']),
  position: z.tuple([z.number(), z.number(), z.number()]),
  rotation: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]),
  color: z.preprocess(
    (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{3}$/.test(c) ? '#' + [...c.slice(1)].map((h) => h + h).join('') : c),
    z.string().regex(/^#[0-9a-fA-F]{6}$/),
  ),
  metalness: z.number().min(0).max(1).default(0),
  roughness: z.number().min(0).max(1).default(0.7),
});
export const PrimitiveModelSchema = z.object({
  name: z.string().min(1).max(80),
  heightMeters: z.number().positive().max(50),
  parts: z.array(PrimitivePartSchema).min(1).max(80),
});
export type PrimitivePart = z.infer<typeof PrimitivePartSchema>;
export type PrimitiveModel = z.infer<typeof PrimitiveModelSchema>;

/** thumbnails / thumbnail: previews of library assets. */
export interface LibraryHit {
  id: string;
  name: string;
  thumbnailUrl: string;
  dimensionsMeters: [number, number, number] | null;
  license: string;
  author: string;
}

/** retrieved_model: a downloaded library asset. */
export interface RetrievedModel {
  id: string;
  name: string;
  gltfUrl: string;
  dimensionsMeters: [number, number, number] | null;
}
