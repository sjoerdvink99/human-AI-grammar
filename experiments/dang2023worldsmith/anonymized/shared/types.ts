// Shared types. Names follow the design identifiers (r1..r28) — see PLAN.md.

/** A visual artifact. Model output is always SVG; human uploads may be raster data URLs. */
export type Visual =
  | { id: string; kind: 'svg'; svg: string; label?: string }
  | { id: string; kind: 'raster'; dataUrl: string; label?: string };

/** Rectangle in the 512×512 image coordinate space. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r10 / r27: a region translated by a tool into model-readable form. */
export interface RegionSpec {
  index: number;
  instruction: string;
  box: Rect; // integers in 0..512
  location: string; // e.g. "upper-left, covering about 20% of the image"
}

/** r25: one element placed on the scene layout canvas. */
export interface LayoutItem {
  elementId: string; // id of a Visual in r24
  box: Rect;
  note: string; // optional per-element role, e.g. "the dog"
}

/** r12: exploration graph. */
export type GraphNode =
  | { id: string; type: 'prompt'; prompt: string; parentId: string | null; createdAt: number }
  | {
      id: string;
      type: 'image';
      image: Visual;
      prompt: string; // the prompt that produced it
      op: string; // which operation produced it
      parentId: string | null;
      createdAt: number;
    };

export interface Graph {
  nodes: GraphNode[];
}

/** Payloads for each model operation (one prompt per operation, server/operations.ts). */
export type ModelRequest =
  | { op: 'generateFromPrompt'; prompt: string } // P1: r1 -> r2
  | { op: 'generateFromSketch'; prompt: string; reference: Visual } // P2: r4 + r5 -> r6
  | { op: 'modifyWithReference'; working: Visual; prompt: string; reference: Visual } // P3: r3 + r1 + r5 -> r6
  | { op: 'modifyRegions'; working: Visual; prompt: string; regions: RegionSpec[] } // P4: r3 + r1 + r8 + r10 -> r11
  | { op: 'modifyFromNode'; image: Visual; prompt: string } // P6: r1_2 + r3_1 -> r14
  | { op: 'generateBranch'; instruction: string; lineage: string[] } // P7: r12 + r16 -> r17
  | { op: 'blendRegion'; composite: Visual; region: RegionSpec } // P8: r19 + r20 + r21 -> r22
  | {
      op: 'composeScene'; // P9/P10: r24 + r25 + r26 + r27 -> r28
      description: string;
      elements: Visual[];
      layout: RegionSpec[]; // r27, index matches elements
    };

export type ModelOp = ModelRequest['op'];

export interface ModelResponse {
  visual?: Visual;
  error?: string;
}
