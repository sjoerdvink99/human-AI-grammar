// Typed representations from design.json. Names follow the design identifiers without versions.

export type ModelChoice = 'haiku' | 'sonnet' | 'opus'; // model_choice: instruction categorical
export const MODEL_CHOICES: ModelChoice[] = ['haiku', 'sonnet', 'opus'];

export type ImageSet = 'images_1' | 'images_2';

/** images: artifact visual (one item of the collection) */
export interface GenImage {
  id: string;
  set: ImageSet;
  prompt: string;
  model: ModelChoice;
  svg: string;
  index: number;
}

/** image_scene_graphs: artifact graph (one per sampled image) */
export interface ImageSceneGraph {
  imageId: string;
  entities: { name: string; attributes: { name: string; value: string }[] }[];
}

/** An attribute node in the scene graph. When `criterion` is set it is an auditing criterion. */
export interface SGAttribute {
  name: string;
  values: { value: string; count: number }[];
  criterionId?: string;
}
export interface SGEntity {
  name: string;
  count: number;
  attributes: SGAttribute[];
}
/** scene_graph / merged_scene_graph: artifact graph (tree root → prompts, entities → attributes → values) */
export interface SceneGraph {
  version: number;
  prompts: { set: ImageSet; text: string }[];
  entities: SGEntity[];
}

/** criterion: instruction record */
export interface Criterion {
  id: string;
  entity: string;
  attribute: string;
  options: string[];
  description: string;
  source: 'user' | 'suggested';
}

/** partial_schema: artifact graph — the subtree a labelling call needs */
export interface PartialSchema {
  criterionId: string;
  entity: string;
  attribute: string;
  description: string;
  options: string[];
}

/** *_labels: label categorical, one per image */
export interface Label {
  value: string;
  by: 'model' | 'human';
}
export type Labels = Record<string /*criterionId*/, Record<string /*imageId*/, Label>>;

/** *_counts: artifact tabular */
export interface CountRow {
  set: ImageSet;
  option: string;
  count: number;
}
export type CountTable = CountRow[];

export type ChartKind = 'criterion' | 'suggested_criterion' | 'comparison' | 'relabeled';
/** *_chart: artifact visual */
export interface Chart {
  id: string;
  kind: ChartKind;
  criterionId: string;
  title: string;
  table: CountTable;
  svg: string;
}

/** criterion_suggestions: artifact record */
export interface CriterionSuggestion {
  id: string;
  entity: string;
  attribute: string;
  options: string[];
  rationale: string;
  /** comparison_images: selection visual — image ids that show the contrast */
  comparisonImageIds: string[];
  /** suggestion_confidence: evaluation numeric */
  confidence?: number;
  confidenceReason?: string;
}

/** bookmarked_evidence: selection visual */
export interface Evidence {
  id: string;
  kind: 'image' | 'chart';
  refId: string;
  caption: string;
  svg: string;
}

export interface Project {
  prompts: string[]; // prompt_1, prompt_2 … (all versions kept)
  imageCount: number;
  modelChoice: ModelChoice;
  images: GenImage[];
  sampledImageIds: string[];
  imageSceneGraphs: ImageSceneGraph[];
  sceneGraph: SceneGraph | null;
  sceneGraphHistory: SceneGraph[];
  criteria: Criterion[];
  labels: Labels;
  charts: Chart[];
  suggestedTopics: string[];
  guidanceTopic: string;
  criterionSuggestions: CriterionSuggestion[];
  promptSuggestions: string[];
  evidence: Evidence[];
  notes: string;
}

export const emptyProject = (): Project => ({
  prompts: [],
  imageCount: 8,
  modelChoice: 'haiku',
  images: [],
  sampledImageIds: [],
  imageSceneGraphs: [],
  sceneGraph: null,
  sceneGraphHistory: [],
  criteria: [],
  labels: {},
  charts: [],
  suggestedTopics: [],
  guidanceTopic: '',
  criterionSuggestions: [],
  promptSuggestions: [],
  evidence: [],
  notes: '',
});

export const UNCLEAR = 'unclear';
