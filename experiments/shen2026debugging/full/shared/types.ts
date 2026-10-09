// Representations from design.json, named after their identifiers (without version).

export interface UploadedImage { id: string; name: string; url: string; path: string }

/** plans: three possible ways to fix the problem */
export interface Plan { title: string; approach: string }

/** documents: relevant documentation pages, issues and forum posts */
export type DocSource = 'vega-lite-docs' | 'github-issue' | 'stackoverflow';
export interface Doc { id: string; source: DocSource; title: string; url?: string; text: string; score?: number }

/** candidate_specs / revised_specs: proposed fixed specifications */
export interface Candidate {
  id: string;
  planIndex: number;
  spec: string;            // Vega-Lite JSON text
  explanation: string;
  valid: boolean;          // compiled by the vega-lite compiler on the server
  errors: string[];
}

/** annotation: the user's sketch on the chart */
export type ShapeKind = 'pen' | 'rect' | 'arrow' | 'note';
export interface Shape {
  kind: ShapeKind;
  points: { x: number; y: number }[];     // pixel coordinates relative to the chart
  dataPoints?: { x: unknown; y: unknown }[]; // same points inverted through the chart's x/y scales when available
  text?: string;           // for notes
  color: string;
}
export interface Annotation { width: number; height: number; shapes: Shape[]; scales?: { x?: string; y?: string } }

/** historical_context: everything learned across debugging rounds */
export interface HistoricalRound {
  round: number;
  plans: Plan[];
  summaries: string[];
  selectedSpec: string;
  feedbackIntent: string;
}
export interface HistoricalContext {
  question: string;
  defectiveSpec: string;
  intent: string;
  rounds: HistoricalRound[];
}

/** Context passed to generation steps: intent_1 in process 2, historical_context_1 in process 4 */
export type GenerationContext =
  | { kind: 'intent'; intent: string; defectiveSpec?: string }
  | { kind: 'history'; history: HistoricalContext };
