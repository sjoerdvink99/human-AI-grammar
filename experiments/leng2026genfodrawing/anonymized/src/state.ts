// Application state: one field per design representation (identifier without version).
import type { Box, Brief, Concept, ConceptFeedback, CopyRequest, Layout, ProductMask, StyleSpec } from "../shared/schemas.ts";

export interface ImageRep { url: string; w: number; h: number }
/** r3: cut-out PNG plus where it sits in the source image (so r4 can be mapped onto it). */
export interface ProductCutout extends ImageRep { offsetX: number; offsetY: number; srcW: number; srcH: number }

export interface BackgroundRound {
  bgPrompt: string;          // r20 version used
  layout: Layout;            // r17 version used
  sketch: string;            // r18 version used
  sketchStrokes: Stroke[];
  backgrounds: string[];     // r22 (after tool_1 select)
  generated: number;         // size of r21
  errors: string[];
}

export interface Stroke { color: string; size: number; points: { x: number; y: number }[] } // normalized

export interface CopyRound { copyLines: string[]; copyRequest: CopyRequest; source: "selected" | "edited" | "polished" }

export interface AppState {
  sourceImage?: ImageRep;            // r1
  region?: Box;                      // r2
  productCutout?: ProductCutout;     // r3
  productMask?: ProductMask;         // r4
  maskFallback?: string;
  brief: Brief;                      // r5
  concepts?: Concept[];              // r6 / r28_1
  shortlist?: Concept[];             // r7 / r28_2
  concept?: Concept;                 // r8 (current version)
  conceptVersions: Concept[];        // r8_1, r8_2, ...
  conceptFeedback: ConceptFeedback;  // r27
  copyRequest: CopyRequest;          // r9
  headlines?: string[];              // r10
  headlineScores?: number[];         // r11
  topHeadlines?: string[];           // r12
  keywords?: string[];               // r13
  supportCopy?: string[];            // r14
  headline?: string;                 // r15
  copyLines?: string[];              // r16
  copyRounds: CopyRound[];           // r16/r9 versions across Process 3 rounds
  layoutModel?: Layout;              // r17_1 (as proposed by the model)
  layout?: Layout;                   // r17_2 / r17_3 (human-edited)
  sketch?: string;                   // r18 (PNG the models see)
  sketchStrokes: Stroke[];           // r18 as editable strokes
  styleSpec: StyleSpec;              // r19
  bgPrompt?: string;                 // r20
  bgRounds: BackgroundRound[];       // r21/r22 per round (Process 4 keeps earlier rounds)
  chosenBackground?: string;         // r23
  harmonizedBackground?: string;     // r24
  composedPoster?: string;           // r25
  finalPoster?: string;              // r26
}

export const initialState: AppState = {
  brief: { productName: "", productDescription: "", audience: "", goal: "", tone: "premium", format: "portrait 4:5" },
  conceptVersions: [],
  conceptFeedback: { feedback: "", keep: "", change: "" },
  copyRequest: { language: "English", tone: "premium", maxHeadlineWords: 7, mustInclude: "", avoid: "" },
  copyRounds: [],
  styleSpec: { style: "gradient abstract", mood: "", colors: "", avoid: "" },
  bgRounds: [],
  sketchStrokes: [],
};

export type Patch = (p: Partial<AppState>) => void;
export interface StepProps { s: AppState; patch: Patch; next: () => void }
