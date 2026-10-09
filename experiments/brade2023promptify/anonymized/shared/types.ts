// Shared types named after design identifiers (version suffix dropped).

/** r4: idea board record */
export interface IdeaBoard { theme: string; ideas: string[]; version: number }

/** r20: generation settings record */
export interface GenSettings { count: number; style: string; background: string }

/** r21 item: generated image (SVG) with its provenance */
export interface GenImage {
  id: string;
  svg: string;
  prompt: string;   // r16 version that produced it (also an r45 entry)
  negative: string; // r19
  settings: GenSettings;
  createdAt: number;
}

/** r30: layout positions in [0,1]^2 keyed by image id */
export type Layout = Record<string, { x: number; y: number }>;

/** r37 item */
export interface ImageRecord { imageId: string; cluster: number; caption: string; keywords: string[] }

/** r38/r39 item */
export interface ClusterTerms { cluster: number; terms: { term: string; count: number }[] }

export const STYLES = ['flat vector', 'line art', 'geometric', 'paper cut-out', 'pixel art', 'painterly'] as const;
export const BACKGROUNDS = ['scene', 'plain light', 'plain dark'] as const;
