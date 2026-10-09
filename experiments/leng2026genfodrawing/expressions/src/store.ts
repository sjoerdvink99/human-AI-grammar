// Application state: one field per design identifier (without version), plus UI status.
import { create } from 'zustand';
import type {
  Association, AssociationSettings, Box, Click, Element, FoundObject, ImageCandidate, Layout, ObjectMask, Photo, Point,
  ReferenceRound, Sketch, Style, VariantSettings, VisualSettings,
} from './types';

export const STAGES = ['Photo', 'Associate', 'Describe', 'Layout & sketch', 'Style & prompt', 'References', 'Draw'] as const;

export interface RefineRound { elements: string[]; visualSettings: VisualSettings }

export interface State {
  stage: number;
  busy: Record<string, string | undefined>; // key → status message
  errors: Record<string, string | undefined>;

  // P1
  photo?: Photo;
  click?: Click;
  objectMask?: ObjectMask;
  foundObject?: FoundObject;
  associationSettings: AssociationSettings;
  associationCandidates: Association[];
  associations: Association[];
  association?: Association;
  associationHistory: Association[]; // association_1, association_2, …
  visualSettings: VisualSettings;
  descriptionCandidates: string[];
  descriptionEmbeddings: number[][];
  visualDescriptions: string[];
  elements: string[][]; // per visual description
  suggestedElements: string[];
  description?: string;
  chosenElements: Element[];
  layoutInitial?: Layout; // layout_1 (model output)
  layout?: Layout; // layout_2 / layout_3 (human-modified)
  sketch: Sketch;
  style: Style;
  imagePrompt?: string;
  rounds: ReferenceRound[]; // P1 round 1 + P4 rounds
  activeRound: number;
  referenceImage?: ImageCandidate;
  pencilSketch?: ImageCandidate;
  drawingReference?: string;
  drawing: Sketch;

  // P2
  variantSettings: VariantSettings;
  associationVariantsRaw: Association[];
  associationVariants: Association[];

  // P3
  refineHistory: RefineRound[];

  // P5
  objectContour?: Point[];
  contourRegion: number[];
  contourSketch?: string;

  set: (p: Partial<State>) => void;
  setBusy: (k: string, msg?: string) => void;
  setError: (k: string, msg?: string) => void;
}

export const emptySketch = (): Sketch => ({ strokes: [], dataUrl: '' });

export const useStore = create<State>((set) => ({
  stage: 0,
  busy: {},
  errors: {},
  associationSettings: { basis: 'any', theme: '', count: 6 },
  associationCandidates: [],
  associations: [],
  associationHistory: [],
  visualSettings: { tone: 'playful', scene: '', complexity: 'moderate', perspective: 'any' },
  descriptionCandidates: [],
  descriptionEmbeddings: [],
  visualDescriptions: [],
  elements: [],
  suggestedElements: [],
  chosenElements: [],
  sketch: emptySketch(),
  style: { medium: 'flat vector illustration', palette: 'warm, limited palette', lineWeight: 'medium', notes: '' },
  rounds: [],
  activeRound: 0,
  drawing: emptySketch(),
  variantSettings: { direction: 'further', note: '', count: 4 },
  associationVariantsRaw: [],
  associationVariants: [],
  refineHistory: [],
  contourRegion: [],
  set: (p) => set(p),
  setBusy: (k, msg) => set((s) => ({ busy: { ...s.busy, [k]: msg } })),
  setError: (k, msg) => set((s) => ({ errors: { ...s.errors, [k]: msg } })),
}));

/** Downstream resets, used when an upstream representation changes (new object, new association, …). */
export const resetFrom = {
  object: (): Partial<State> => ({
    associationCandidates: [], associations: [], association: undefined, associationHistory: [],
    associationVariantsRaw: [], associationVariants: [], objectContour: undefined, contourRegion: [], contourSketch: undefined,
    ...resetFrom.association(),
  }),
  association: (): Partial<State> => ({
    descriptionCandidates: [], descriptionEmbeddings: [], visualDescriptions: [], elements: [], suggestedElements: [],
    description: undefined, chosenElements: [], refineHistory: [], ...resetFrom.elements(),
  }),
  elements: (): Partial<State> => ({
    layoutInitial: undefined, layout: undefined, imagePrompt: undefined, rounds: [], activeRound: 0,
    referenceImage: undefined, pencilSketch: undefined, drawingReference: undefined,
  }),
};

export const objectBoxOf = (layout?: Layout): Box | undefined => layout?.find((b) => b.isObject);
