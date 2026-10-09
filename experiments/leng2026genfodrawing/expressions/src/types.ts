// Representations from design.json. Each type is named after its identifier without the version suffix.

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** photo: artifact visual */
export interface Photo { dataUrl: string; width: number; height: number }

/** click: selection spatial — photo pixel coordinates */
export type Click = Point;

/** object_mask: selection spatial — polygon in photo pixel coordinates */
export interface ObjectMask { polygon: Point[]; bbox: Rect; label: string }

/** found_object: artifact visual — transparent cut-out cropped to the mask bbox */
export interface FoundObject { dataUrl: string; width: number; height: number; label: string }

export const ASSOCIATION_BASES = ['shape', 'function', 'meaning'] as const;
export type AssociationBasis = (typeof ASSOCIATION_BASES)[number];

/** association_settings: instruction record */
export interface AssociationSettings {
  basis: AssociationBasis | 'any';
  theme: string;
  count: number;
}

/** association_candidates / associations / association / association_variants: artifact record */
export interface Association {
  id: string;
  concept: string;
  basis: AssociationBasis;
  rationale: string;
  score?: number;
  reason?: string;
}

/** association_variant_settings: instruction record */
export interface VariantSettings {
  direction: 'closer' | 'further' | 'funnier' | 'more poetic';
  note: string;
  count: number;
}

/** visual_settings: instruction record */
export interface VisualSettings {
  tone: 'playful' | 'poetic' | 'surreal' | 'dramatic';
  scene: string;
  complexity: 'minimal' | 'moderate' | 'rich';
  perspective: 'front' | 'side' | 'top-down' | 'any';
}

/** element / suggested_element / chosen_element: artifact language */
export interface Element { text: string; source: number | 'suggested' | 'user' }

/** layout: artifact spatial — boxes on a CANVAS×CANVAS canvas */
export interface Box extends Rect { id: string; label: string; isObject?: boolean }
export type Layout = Box[];
export const CANVAS = 512;

export interface Stroke { points: Point[]; width: number; color: string }
/** sketch / drawing: artifact visual */
export interface Sketch { strokes: Stroke[]; dataUrl: string }

/** style: instruction record */
export interface Style { medium: string; palette: string; lineWeight: 'fine' | 'medium' | 'bold'; notes: string }

/** image_candidates / reference_images / reference_image / pencil_sketch: artifact visual */
export interface ImageCandidate { id: string; svg: string; dataUrl: string }

/** P4 rounds: each generation round keeps the inputs it used */
export interface ReferenceRound {
  round: number;
  layout: Layout;
  sketch: Sketch;
  imagePrompt: string;
  candidates: ImageCandidate[];
  references: ImageCandidate[];
}
