// Orchestration of the design's transformations. Each function names the steps it implements.
import { op } from './api';
import { emptySketch, objectBoxOf, resetFrom, useStore } from './store';
import type { Association, Box, Click, ImageCandidate, Layout, Point, Rect, ReferenceRound, VisualSettings } from './types';
import { CANVAS } from './types';
import { cutOut, imageFeatures, markClick, strokesToPng, tool2Compose, tool2ContourSketch, tool2ExtractContour, toCandidate } from './tools/raster';
import { tool1SelectDiverse, tool1SelectImages } from './tools/tool1';
import { fitObjectBox, selectContourRegion } from './tools/tool2';

const S = () => useStore.getState();

async function run<T>(key: string, msg: string, fn: () => Promise<T>): Promise<T | undefined> {
  S().setBusy(key, msg);
  S().setError(key, undefined);
  try {
    return await fn();
  } catch (e) {
    S().setError(key, (e as Error).message);
    return undefined;
  } finally {
    S().setBusy(key, undefined);
  }
}

// P1: [human select] click → [model_1 extract] found_object + object_mask
export const selectAndExtract = (click: Click) =>
  run('segment', 'Finding the object you clicked…', async () => {
    const { photo } = S();
    if (!photo) return;
    S().set({ click, objectMask: undefined, foundObject: undefined, ...resetFrom.object() });
    const markedPhoto = await markClick(photo, click);
    const mask = await op<{ polygon: Point[]; bbox: Rect; label: string }>('segment', { photo: { width: photo.width, height: photo.height }, markedPhoto, click });
    const foundObject = await cutOut(photo, mask.polygon, mask.bbox, mask.label);
    S().set({ objectMask: mask, foundObject });
  });

// P1: [model_2 generate]~ association_candidates → [model_2 select] associations
export const generateAssociations = () =>
  run('associations', 'Generating associations…', async () => {
    const { foundObject, associationSettings } = S();
    if (!foundObject) return;
    S().set({ associationCandidates: [], associations: [] });
    const candidates = await op<Association[]>('associationCandidates', { foundObject, settings: associationSettings });
    S().set({ associationCandidates: candidates });
    S().setBusy('associations', 'Picking the strongest associations…');
    const associations = await op<Association[]>('selectAssociations', { foundObject, settings: associationSettings, candidates, count: associationSettings.count });
    S().set({ associations });
  });

// P1: [human select] association
export const chooseAssociation = (a: Association) => {
  const { association, associationHistory } = S();
  if (association?.id === a.id) return;
  S().set({ association: a, associationHistory: [...associationHistory, a], ...resetFrom.association() });
};

// P1: [model_2 generate]~ description_candidates → [model_3 translate] description_embeddings → [tool_1 select]
//     visual_descriptions → [model_2 extract] elements → [model_2 expand]~ suggested_elements
export const generateDescriptions = () =>
  run('descriptions', 'Writing visual descriptions…', async () => {
    const { foundObject, association, visualSettings } = S();
    if (!foundObject || !association) return;
    S().set({ ...resetFrom.association() });
    const descriptionCandidates = await op<string[]>('descriptionCandidates', { foundObject, association, visualSettings });
    S().set({ descriptionCandidates });
    S().setBusy('descriptions', 'Embedding descriptions…');
    const descriptionEmbeddings = await op<number[][]>('embed', { texts: descriptionCandidates });
    const visualDescriptions = tool1SelectDiverse(descriptionCandidates, descriptionEmbeddings, 4);
    S().set({ descriptionEmbeddings, visualDescriptions });
    S().setBusy('descriptions', 'Extracting elements…');
    const elements = await op<string[][]>('extractElements', { visualDescriptions });
    S().set({ elements });
    S().setBusy('descriptions', 'Suggesting more elements…');
    const suggestedElements = await op<string[]>('expandElements', {
      foundObject: { ...foundObject, dataUrl: '' }, association, visualSettings, visualDescriptions, elements: [...new Set(elements.flat())],
    });
    S().set({ suggestedElements });
  });

// P1: [model_2 generate]~ layout_1 (object box placed deterministically, elements by the model)
export const generateLayout = () =>
  run('layout', 'Laying out the elements…', async () => {
    const { foundObject, description, chosenElements } = S();
    if (!foundObject || !description) return;
    const r = fitObjectBox(foundObject.width, foundObject.height, CANVAS);
    const objectBox: Box = { id: 'object', label: foundObject.label, isObject: true, ...r };
    S().set({ ...resetFrom.elements() });
    const layout = await op<Layout>('layout', { foundObject, description, chosenElements: chosenElements.map((e) => e.text), objectBox });
    S().set({ layoutInitial: layout, layout: layout.map((b) => ({ ...b })) });
  });

// P1: [model_2 compose]~ image_prompt
export const composePrompt = () =>
  run('prompt', 'Composing the image prompt…', async () => {
    const { foundObject, description, chosenElements, layout, sketch, style } = S();
    if (!foundObject || !description || !layout) return;
    const imagePrompt = await op<string>('composePrompt', {
      foundObject, description, chosenElements: chosenElements.map((e) => e.text), layout, sketchPng: strokesToPng(sketch.strokes), style,
    });
    S().set({ imagePrompt });
  });

const N_CANDIDATES = 4;
const N_REFERENCES = 3;

// P1 / P4: [model_4 generate]~ image_candidates → [tool_1 select] reference_images. Each round keeps its inputs.
export const generateReferences = () =>
  run('images', `Generating ${N_CANDIDATES} reference images…`, async () => {
    const { foundObject, layout, sketch, imagePrompt, rounds } = S();
    if (!foundObject || !layout || !imagePrompt) return;
    const sketchPng = strokesToPng(sketch.strokes);
    const roundNo = rounds.length + 1;
    let done = 0;
    const results = await Promise.allSettled(
      Array.from({ length: N_CANDIDATES }, (_, i) =>
        op<string>('generateImage', { foundObject, layout, sketchPng, imagePrompt, variant: i, of: N_CANDIDATES }).then((svg) => {
          done++;
          S().setBusy('images', `Generating reference images… ${done}/${N_CANDIDATES}`);
          return toCandidate(`r${roundNo}-${i + 1}`, svg);
        }),
      ),
    );
    const candidates = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (candidates.length === 0) throw new Error((results[0] as PromiseRejectedResult).reason?.message ?? 'all generations failed');
    const features = await Promise.all(candidates.map((c) => imageFeatures(c.dataUrl)));
    const references = tool1SelectImages(candidates, features, N_REFERENCES);
    const round: ReferenceRound = { round: roundNo, layout: layout.map((b) => ({ ...b })), sketch: { ...sketch }, imagePrompt, candidates, references };
    S().set({ rounds: [...rounds, round], activeRound: rounds.length, referenceImage: undefined, pencilSketch: undefined, drawingReference: undefined });
  });

// P1: [human select] reference_image → [model_5 translate] pencil_sketch → [tool_2 compose] drawing_reference
export const makeDrawingReference = (ref: ImageCandidate) =>
  run('pencil', 'Turning the reference into a pencil sketch…', async () => {
    const { foundObject, rounds, activeRound } = S();
    const objectBox = objectBoxOf(rounds[activeRound]?.layout);
    if (!foundObject || !objectBox) return;
    S().set({ referenceImage: ref, pencilSketch: undefined, drawingReference: undefined });
    const svg = await op<string>('pencil', { referenceSvg: ref.svg });
    const pencilSketch = toCandidate(`${ref.id}-pencil`, svg);
    const drawingReference = await tool2Compose(pencilSketch, foundObject, objectBox);
    S().set({ pencilSketch, drawingReference, drawing: emptySketch(), stage: 6 });
  });

// P2: [human specify] variant settings → [model_2 generate]~ association_variants_1 → [model_2 select] association_variants_2
export const generateVariants = () =>
  run('variants', 'Generating association variants…', async () => {
    const { foundObject, association, associationSettings, variantSettings } = S();
    if (!foundObject || !association) return;
    S().set({ associationVariantsRaw: [], associationVariants: [] });
    const raw = await op<Association[]>('associationVariants', { foundObject, association, associationSettings, variantSettings });
    S().set({ associationVariantsRaw: raw });
    S().setBusy('variants', 'Picking the strongest variants…');
    const associationVariants = await op<Association[]>('selectAssociations', { foundObject, settings: variantSettings, candidates: raw, count: variantSettings.count });
    S().set({ associationVariants });
  });

// P2: [human select] association_2 — becomes the current association; downstream work restarts at Describe.
export const chooseVariant = (a: Association) => {
  const { associationHistory } = S();
  const v = { ...a, id: `a${associationHistory.length + 1}` };
  S().set({ association: v, associationHistory: [...associationHistory, v], associations: [...S().associations, v], ...resetFrom.association(), associationVariants: [], associationVariantsRaw: [], stage: 2 });
};

// P3: [human modify] chosen_elements_2 + visual_settings_2 → [model_2 modify]~ → back to chosen_elements + visual_settings
export const refineElements = (elements: string[], visualSettings: VisualSettings) =>
  run('refine', 'Refining elements and settings…', async () => {
    const { description, chosenElements, refineHistory } = S();
    if (!description) return;
    const prev = { elements: chosenElements.map((e) => e.text), visualSettings: S().visualSettings };
    const out = await op<{ elements: string[]; visualSettings: VisualSettings }>('modifyElements', { description, chosenElements: elements, visualSettings });
    S().set({
      chosenElements: out.elements.map((text) => ({ text, source: 'user' as const })),
      visualSettings: out.visualSettings,
      refineHistory: [...refineHistory, prev],
      ...resetFrom.elements(),
    });
  });

// P5: [tool_2 extract] object_contour → [human select] contour_region → [tool_2 translate] contour_sketch
export const extractContour = () => {
  const { objectMask } = S();
  if (!objectMask) return;
  S().set({ objectContour: tool2ExtractContour(objectMask.polygon, objectMask.bbox), contourRegion: [], contourSketch: undefined });
};
export const selectContour = (rect: Rect) => {
  const { objectContour, foundObject } = S();
  if (!objectContour || !foundObject) return;
  const contourRegion = selectContourRegion(objectContour, rect);
  S().set({ contourRegion, contourSketch: contourRegion.length > 1 ? tool2ContourSketch(objectContour, contourRegion, foundObject.width, foundObject.height) : undefined });
};

