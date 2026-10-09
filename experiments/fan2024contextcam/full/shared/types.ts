// Typed representations from design.json. Names follow the design identifiers without their version suffix.

/** context: collected context such as location, screen content, expression, weather and music (artifact record). */
export const CONTEXT_KEYS = ['time', 'location', 'weather', 'screen_content', 'facial_expression', 'music'] as const;
export type ContextKey = (typeof CONTEXT_KEYS)[number];
export type ContextRecord = Partial<Record<ContextKey, string>>;

/** standard_vector / vice_vector: relevance score per context item, 0..1 (label numeric). */
export type RelevanceVector = Partial<Record<ContextKey, number>>;

/** selected_context / alternate_context: subset of the context items (selection record). */
export type ContextSelection = ContextRecord;

/** editing_model / photo_editing_model: the chosen conditional image editing method (selection categorical). */
export const EDITING_METHODS = [
  'instruct_edit',
  'inpaint_add',
  'remove_replace',
  'style_transfer',
  'background_replace',
  'color_light',
] as const;
export type EditingMethod = (typeof EDITING_METHODS)[number];
export const EDITING_METHOD_LABELS: Record<EditingMethod, string> = {
  instruct_edit: 'Instruction edit (global, keeps layout)',
  inpaint_add: 'Inpaint: add an object in a region',
  remove_replace: 'Inpaint: remove or replace an object',
  style_transfer: 'Style transfer',
  background_replace: 'Background replacement',
  color_light: 'Colour & lighting adjustment',
};

/** preferences: summarized preferred subjects, styles and themes (artifact record). */
export interface Preferences {
  subjects: string[];
  styles: string[];
  themes: string[];
  summary: string;
  updated_at?: string;
}

/** image / photo_edit: a visual artifact. The SVG image provider returns SVG markup. */
export interface ImageArtifact {
  mime: 'image/svg+xml';
  data: string; // SVG markup
}

export type ThemeKind = 'default' | 'photo' | 'future';
export type IdeationKind = 'image' | 'revision' | 'photo' | 'future';
