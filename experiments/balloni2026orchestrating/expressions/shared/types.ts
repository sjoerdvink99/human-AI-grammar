// Typed state named after the design's identifiers (version suffix dropped).

export type ModelName = 'haiku' | 'sonnet' | 'opus';

/** (views: artifact visual)* — one rendered viewpoint of the object, encoded as SVG. */
export interface View {
  index: number;
  azimuth: number; // degrees around the object, 0 = front
  label: string; // e.g. "front", "right side"
  svg: string; // sanitized SVG, viewBox 0 0 512 512
}

/** (question_graphs: artifact graph)* — DSG-style yes/no questions with dependencies. */
export interface QuestionNode {
  id: string;
  question: string;
  category: 'entity' | 'attribute' | 'relation' | 'count' | 'other';
  parents: string[];
}
export interface QuestionGraph {
  nodes: QuestionNode[];
}

/** (answers: evaluation categorical)* */
export type Answer = 'yes' | 'no';

/** (settings: instruction record) */
export interface InpaintSettings {
  strength: 'subtle' | 'moderate' | 'strong';
  crossViewConsistency: boolean;
  model: ModelName;
}

/** (decision: evaluation categorical) */
export type Decision = 'accept' | 'refine';

/** (object_3d: artifact spatial) */
export interface Primitive {
  type: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus';
  name?: string;
  position: [number, number, number];
  rotation: [number, number, number]; // radians
  scale: [number, number, number];
  color: string; // #rrggbb
}
export interface Object3D {
  primitives: Primitive[];
}

export type StepStatus = 'pending' | 'running' | 'done' | 'error';
export interface Step {
  key: string; // e.g. "model_1 generate"
  label: string;
  status: StepStatus;
  error?: string;
  ms?: number;
}

export interface Process1 {
  status: 'idle' | 'running' | 'done' | 'error';
  steps: Step[];
  views?: View[]; // views_1
  viewPrompts?: string[]; // view_prompts_1
  questionGraphs?: QuestionGraph[]; // question_graphs_1
  answers?: Answer[][]; // answers_1
  scores?: number[]; // scores_1
  metaPrompts?: string[]; // meta_prompts_1
  optimizedPrompts?: string[]; // optimized_prompts_1
}

export interface Round {
  id: number;
  status: 'running' | 'review' | 'accepted' | 'discarded' | 'error';
  steps: Step[];
  selectedViews: number[]; // selected_views_1
  inpaintPrompt: string; // inpaint_prompt_1
  maskFiles: Record<number, string>; // masks_1 (file names, PNG)
  settings: InpaintSettings; // settings_1
  imageGridFile?: string; // image_grid_1 (PNG render)
  gridMaskFile?: string; // grid_mask_1 (PNG)
  editedGridFile?: string; // edited_grid_1 (PNG render)
  editedViews?: string[]; // edited_views_1 (SVG, same order as selectedViews)
  views2?: View[]; // views_2
  decision?: Decision; // decision_1
  error?: string;
}

export interface Process3 {
  status: 'idle' | 'running' | 'done' | 'error';
  error?: string;
  fromRound?: number;
  object3d?: Object3D; // object_3d_1
}

export interface Project {
  id: string;
  createdAt: string;
  referenceImageFile: string; // reference_image_1
  description: string; // description_1
  numViews: number;
  model: ModelName;
  p1: Process1;
  rounds: Round[];
  acceptedRound?: number;
  p3: Process3;
}
