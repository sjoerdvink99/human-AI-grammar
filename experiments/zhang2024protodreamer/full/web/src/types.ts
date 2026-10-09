// Application state, named after the design's representation identifiers.
import type { Photo } from './tools/image';
import type { ColorMask, LocalPrompt } from './tools/prepare';
import type { Style } from './design/styles';

/** One round of process 1, made for physical_model_N (N = version). Process 4 starts a new round. */
export interface Round {
  version: number; // physical_model_<version>, captured_image_<version>
  physical_model: { note: string; built: boolean };
  captured_image?: Photo;
  requirements: string;
  style: Style;
  // tool_3 outputs
  global_prompt?: string;
  local_prompts?: LocalPrompt[];
  color_masks?: (ColorMask & { png: string; overlay: string })[];
  warnings?: string[];
  styled_prompt?: string;
  control_weights?: number[];
  // model outputs
  initial_scheme?: string;
  candidate_schemes?: (string | null)[];
}

/** scheme and every version derived from it in processes 2 and 3. */
export interface SchemeVersion {
  id: string;
  kind: 'scheme' | 'regenerated_scheme' | 'adjusted_scheme';
  svg: string;
  width: number;
  height: number;
  round: number;
  parentId?: string;
  note: string;
}

export type Busy = { label: string; started: number } | null;
