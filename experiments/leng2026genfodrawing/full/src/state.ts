// Application state. Field names follow the design identifiers without version suffix;
// versioned representations keep their history where a later step compares or reverts them.
import { createContext, useContext } from 'react';
import type {
  Association,
  AssociationSettings,
  AssociationVariantSettings,
  Box,
  Layout,
  Point,
  ReferenceImage,
  Stroke,
  Style,
  VisualDescription,
  VisualSettings,
} from './types.ts';
import type { Mask } from './lib/segment.ts';

export const STAGES = [
  { key: 'photo', title: 'Found object' },
  { key: 'ideas', title: 'Associations' },
  { key: 'description', title: 'Description' },
  { key: 'sketch', title: 'Layout & sketch' },
  { key: 'generate', title: 'References' },
  { key: 'draw', title: 'Pencil & draw' },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];

export interface DescriptionVersion {
  description: string;
  chosen_elements: string[];
  visual_settings: VisualSettings;
  note: string;
}

export interface GenerationRound {
  round: number;
  image_prompt: string;
  candidate_count: number;
  dropped: { index: number; reasons: string[] }[];
  images: ReferenceImage[];
}

export interface AppState {
  stage: StageKey;
  // Process 1
  photo: string | null;
  click: Point | null;
  object_mask: Mask | null; // full photo resolution
  object_mask_crop: Mask | null; // cropped to bbox (aligned with found_object)
  found_object: string | null; // transparent PNG cut-out
  found_object_aspect: number; // w/h in photo pixels
  object_box: Box | null; // where the user positions the object on the paper (normalized)
  association_settings: AssociationSettings;
  association_candidates: Association[];
  associations: Association[];
  association: Association | null;
  association_history: Association[]; // association_1, association_2, …
  visual_settings: VisualSettings;
  description_candidates: string[];
  dropped_descriptions: { text: string; reason: string }[];
  visual_descriptions: VisualDescription[];
  description_index: number | null;
  description: string | null;
  chosen_elements: string[];
  description_versions: DescriptionVersion[]; // Process 3 rounds
  layout_suggested: Layout | null; // layout_1
  layout: Layout | null; // layout_2, layout_3, …
  strokes: Stroke[]; // sketch layer (hand + contour strokes)
  style: Style;
  image_prompt: string | null;
  image_prompt_versions: string[];
  rounds: GenerationRound[]; // Process 4 keeps every round
  reference_image_id: string | null;
  pencil_sketch: string | null;
  drawing_reference: string | null;
  drawing: string | null;
  // Process 2
  association_variant_settings: AssociationVariantSettings;
  association_variants_1: Association[];
  association_variants_2: Association[];
  // Process 5
  object_contour: Point[] | null;
  contour_region: boolean[] | null;
}

export const initialState: AppState = {
  stage: 'photo',
  photo: null,
  click: null,
  object_mask: null,
  object_mask_crop: null,
  found_object: null,
  found_object_aspect: 1,
  object_box: null,
  association_settings: { categories: ['animals', 'people'], interpretation: 'either', count: 8, interests: '' },
  association_candidates: [],
  associations: [],
  association: null,
  association_history: [],
  visual_settings: { mood: 'whimsical', composition: 'subject in a scene' },
  description_candidates: [],
  dropped_descriptions: [],
  visual_descriptions: [],
  description_index: null,
  description: null,
  chosen_elements: [],
  description_versions: [],
  layout_suggested: null,
  layout: null,
  strokes: [],
  style: { style: "children's book", detail: 'medium' },
  image_prompt: null,
  image_prompt_versions: [],
  rounds: [],
  reference_image_id: null,
  pencil_sketch: null,
  drawing_reference: null,
  drawing: null,
  association_variant_settings: { vary: 'subject', count: 6 },
  association_variants_1: [],
  association_variants_2: [],
  object_contour: null,
  contour_region: null,
};

export type Action = { type: 'patch'; patch: Partial<AppState> } | { type: 'reset' };

export function reducer(s: AppState, a: Action): AppState {
  if (a.type === 'reset') return initialState;
  return { ...s, ...a.patch };
}

/** Fields derived from a given representation; cleared when that representation changes. */
export const downstreamOf = {
  found_object: (): Partial<AppState> => ({
    association_candidates: [],
    associations: [],
    association: null,
    association_history: [],
    association_variants_1: [],
    association_variants_2: [],
    object_contour: null,
    contour_region: null,
    strokes: [],
    ...downstreamOf.association(),
  }),
  association: (): Partial<AppState> => ({
    description_candidates: [],
    dropped_descriptions: [],
    visual_descriptions: [],
    description_index: null,
    description: null,
    chosen_elements: [],
    description_versions: [],
    ...downstreamOf.description(),
  }),
  description: (): Partial<AppState> => ({
    layout_suggested: null,
    layout: null,
    ...downstreamOf.images(),
  }),
  images: (): Partial<AppState> => ({
    image_prompt: null,
    image_prompt_versions: [],
    rounds: [],
    reference_image_id: null,
    pencil_sketch: null,
    drawing_reference: null,
    drawing: null,
  }),
};

export const StoreContext = createContext<{ s: AppState; patch: (p: Partial<AppState>) => void } | null>(null);
export function useStore() {
  const v = useContext(StoreContext);
  if (!v) throw new Error('no store');
  return v;
}

export function selectedReference(s: AppState): ReferenceImage | null {
  for (const r of s.rounds) for (const im of r.images) if (im.id === s.reference_image_id) return im;
  return null;
}

export function stageReachable(s: AppState, k: StageKey): boolean {
  switch (k) {
    case 'photo':
      return true;
    case 'ideas':
      return !!s.found_object && !!s.object_box;
    case 'description':
      return !!s.association;
    case 'sketch':
      return !!s.description && s.chosen_elements.length > 0;
    case 'generate':
      return !!s.layout;
    case 'draw':
      return !!s.reference_image_id;
  }
}
