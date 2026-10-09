// Types shared by the frontend and the backend. Names follow design.json identifiers.

export const STYLE_CHOICES = [
  'pencil sketch',
  'ink line art',
  'marker rendering',
  'watercolor',
  'blueprint',
  'flat vector',
] as const;
/** style_choice: instruction categorical */
export type StyleChoice = (typeof STYLE_CHOICES)[number];

/** Which canvas interaction produced a request (used for prompts and provenance colours). */
export type RequestKind =
  | 'select-generate' // process 2
  | 'semantic' // process 3
  | 'transform' // process 4
  | 'variation' // process 5
  | 'style' // process 6
  | 'stamp' // process 7
  | 'lens' // process 8
  | 'remix' // process 9
  | 'redraw'; // process 10

export type ControlType = 'lineart' | 'scribble' | 'none';
export type Fidelity = 'low' | 'medium' | 'high';

/**
 * generation_request / transform_requests / variation_requests / style_requests /
 * lens_request / remix_request / redraw_request: instruction record.
 * Built by deterministic tool steps on the client, consumed by model_1.
 */
export interface GenRequest {
  op: 'generate' | 'modify';
  kind: RequestKind;
  /** Textual guidance, already weighted by the tool step (may be empty). */
  prompt: string;
  style?: StyleChoice;
  /** PNG data URL of the source content (selection, lens region, composite, drawn-over sketch). */
  sourceImage?: string;
  /** SVG markup of the source when it is a single generated sketch. */
  sourceSvg?: string;
  /** PNG data URL of the style reference (process 6). */
  styleImage?: string;
  /** Structure guidance, the analogue of a ControlNet type and weight (processes 4, 5). */
  control?: { type: ControlType; weight: number };
  /** Analogue of the diffusion guidance scale (process 5): 1 (loose) .. 15 (strict). */
  guidanceScale?: number;
  /** Style fidelity from distance (process 6). */
  fidelity?: Fidelity;
  /** Optional model_2 output appended to the prompt (process 13). */
  augmentedIntent?: string;
}

export interface Model1Response {
  svg: string;
}
