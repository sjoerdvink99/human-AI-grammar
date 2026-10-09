// Types shared by the browser and the server. Names follow the design identifiers (without version suffix).

export interface Point {
  x: number;
  y: number;
}

/** One item of brush_strokes* (kind edge|color) or subtract_strokes* (kind erase). instruction spatial. */
export interface Stroke {
  kind: "edge" | "color" | "erase";
  color: string; // hex, only meaningful for kind=color
  size: number; // brush diameter in image pixels
  points: Point[]; // image coordinates
}

/** edit_settings: instruction record for the Add brush (process 1/2). */
export interface EditSettings {
  brushKind: "edge" | "color";
  brushSize: number; // 1..60
  color: string; // hex
  maskShape: "strokes" | "hull"; // how mask_1 is derived from strokes
  maskPadding: number; // px dilation of the mask, 0..60
  strength: "subtle" | "balanced" | "bold"; // how far model_3 may depart from image_1 inside the mask
}

/** subtract_settings: instruction record for the Subtract brush (process 3). */
export interface SubtractSettings {
  brushSize: number; // 4..80
  maskPadding: number; // 0..60
  fill: "background" | "smooth"; // what should replace the removed content
}

export const DEFAULT_EDIT_SETTINGS: EditSettings = {
  brushKind: "edge",
  brushSize: 4,
  color: "#d0342c",
  maskShape: "hull",
  maskPadding: 16,
  strength: "balanced",
};

export const DEFAULT_SUBTRACT_SETTINGS: SubtractSettings = {
  brushSize: 24,
  maskPadding: 10,
  fill: "background",
};

// ---- API payloads (images are PNG data URLs) ----

export interface GuessPromptRequest {
  image: string; // image_1
  strokesOverlay: string; // brush_strokes* rendered over image_1
  strokes: Stroke[];
  settings: EditSettings;
}
export interface GuessPromptResponse {
  prompt: string; // prompt_1
}

export interface ExtractEdgesRequest {
  image: string; // image_1
  width: number;
  height: number;
}
export interface ExtractEdgesResponse {
  svg: string; // edges_1 as SVG (white lines on black)
}

export interface ModifyRequest {
  mode: "add" | "subtract";
  image: string; // image_1
  edgeCondition: string; // edge_condition / subtract_edge_condition
  colorCondition: string; // color_condition / subtract_color_condition
  mask: string; // mask / subtract_mask (white = editable)
  prompt?: string; // prompt_1 or prompt_2 (add mode only)
  editSettings?: EditSettings;
  subtractSettings?: SubtractSettings;
  width: number;
  height: number;
}
export interface ModifyResponse {
  svg: string; // painting of the masked region; composited into image_1 by the browser
  summary: string;
}
