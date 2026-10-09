// Typed application state, one type per representation in design.json.

/** heritage_knowledge (artifact language): one encyclopedic entry per section. */
export interface HeritageSection {
  id: string;
  title: string;
  text: string;
  /** id of the historical scene illustrating this section */
  sceneId: string;
}

/** heritage_taxonomy (artifact graph): topic tree; leaves reference sections. */
export interface TaxonomyNode {
  id: string;
  label: string;
  sectionId?: string;
  children?: TaxonomyNode[];
}

/** historical_scenes (artifact visual)*: an illustrated historical moment. */
export interface HistoricalScene {
  id: string;
  title: string;
  year: string;
  svg: string;
}

/** authenticity_rules (instruction record). */
export interface AuthenticityRule {
  id: string;
  aspect: string;
  rule: string;
  /** terms that must never appear in a scene prompt; enforced in code */
  forbiddenTerms: string[];
}

/** scene_settings (instruction record). */
export interface SceneSettings {
  era: string;
  season: string;
  timeOfDay: string;
  weather: string;
  style: string;
  viewpoint: string;
}

/** category_descriptions (artifact language)* */
export interface CategoryDescription {
  category: string;
  description: string;
}

/** prompt_1 (instruction language) plus notes on what the authenticity pass changed. */
export interface RevisedPrompt {
  prompt: string;
  changes: { ruleId: string; note: string }[];
  /** forbidden terms still present after the model's revision (should be empty) */
  violations: string[];
}

/** synthesis_request (instruction record), composed by tool_2. */
export interface SynthesisRequest {
  prompt: string;
  settings: SceneSettings;
  rules: { id: string; rule: string }[];
  renderingId: string;
  count: number;
  seeds: number[];
  canvas: { width: number; height: number };
}

/** images (artifact visual)*: one generated scene. */
export interface GeneratedImage {
  id: string;
  title: string;
  caption: string;
  svg: string;
  seed: number;
}

/** saved_image (artifact visual) */
export interface SavedImage extends GeneratedImage {
  savedAt: string;
  prompt: string;
  settings: SceneSettings;
}
