// Representations from design.json. Names follow the identifiers (without version).
import { z } from 'zod';

// r1 query, r2 brief: instruction language (plain strings)

// r3: artifact record* — retrieved inspiration sources
export const SourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  snippet: z.string(),
  url: z.string(),
  origin: z.enum(['wikipedia', 'offline']),
});
export type Source = z.infer<typeof SourceSchema>;

// r4: label record — labels for every source (r4_1 model-assigned, r4_2 human-edited)
export const RELEVANCE = ['high', 'medium', 'low'] as const;
export const SourceLabelSchema = z.object({
  theme: z.string().min(1).max(60),
  keywords: z.array(z.string().min(1).max(40)).min(1).max(6),
  relevance: z.enum(RELEVANCE),
});
export type SourceLabel = z.infer<typeof SourceLabelSchema>;
export type SourceLabels = Record<string, SourceLabel>; // keyed by Source.id

// r5: selection record* — a chosen source together with its (edited) labels
export interface Selection {
  sourceId: string;
  title: string;
  snippet: string;
  label: SourceLabel;
}

// r6: instruction categorical — kind of concept to produce
export const CONCEPT_TYPES = ['campaign', 'product', 'story', 'event', 'service'] as const;
export type ConceptType = (typeof CONCEPT_TYPES)[number];

// r7 / r10 / r11: artifact record — an idea
export const IdeaSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(800),
  rationale: z.string().min(1).max(600),
  sourceIds: z.array(z.string()),
});
export type Idea = z.infer<typeof IdeaSchema>;

// r8: artifact numeric* — attribute vector per idea (model_2 translate)
export const VECTOR_DIMENSIONS = [
  'novelty',
  'feasibility',
  'emotional',
  'playful',
  'practical',
  'technological',
  'social',
  'visual',
] as const;
export interface IdeaVector {
  ideaId: string;
  values: number[]; // aligned with VECTOR_DIMENSIONS, each 0..1
}

// r9: evaluation numeric* — computed by tool_2 evaluate
export interface IdeaScore {
  ideaId: string;
  diversity: number; // mean euclidean distance to other ideas, normalised 0..1
  novelty: number; // the novelty attribute 0..1
  score: number; // combined
}

// r12: instruction record — refinement request
export const RefinementSchema = z.object({
  target: z.string().min(1), // field name or "whole"
  direction: z.string().min(1).max(1000),
  keep: z.array(z.string()),
});
export type Refinement = z.infer<typeof RefinementSchema>;

// r13: label record — attributes the human assigns
export const AttributesSchema = z.object({
  audience: z.string().max(200),
  tone: z.string().max(100),
  keyMessage: z.string().max(400),
  mustInclude: z.string().max(400),
});
export type Attributes = z.infer<typeof AttributesSchema>;

// r14: artifact record — a directed concept
export const ConceptSchema = z.object({
  title: z.string().min(1).max(120),
  tagline: z.string().min(1).max(200),
  description: z.string().min(1).max(1500),
  audience: z.string().min(1).max(200),
  tone: z.string().min(1).max(100),
  keyElements: z.array(z.string().min(1).max(200)).min(1).max(8),
});
export type Concept = z.infer<typeof ConceptSchema>;

// r15: instruction categorical — illustration style
export const VISUAL_STYLES = ['flat', 'line-art', 'geometric', 'retro', 'playful'] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];

// r18: instruction categorical — copy format
export const COPY_FORMATS = ['headline', 'slogan', 'social-post', 'pitch', 'poster-text'] as const;
export type CopyFormat = (typeof COPY_FORMATS)[number];
export const COPY_LIMITS: Record<CopyFormat, number> = {
  headline: 90,
  slogan: 70,
  'social-post': 280,
  pitch: 500,
  'poster-text': 160,
};

// r20: instruction categorical — layout template
export const LAYOUTS = ['bold', 'minimal', 'quote', 'banner'] as const;
export type Layout = (typeof LAYOUTS)[number];

// r16 / r17 / r22: artifact visual — SVG markup strings
export interface Visual {
  id: string; // 'r17_1' | 'r17_2' | 'r17_3'
  label: string;
  svg: string;
}
