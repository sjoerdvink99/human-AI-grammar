// Server-side application state, named after the design's representations.
import { Projection } from './project.js';
import type { SAEModel } from './sae.js';

export interface Sentence { id: number; text: string; category: string | null; clusterId: number | null }

export interface Concept {
  id: number;
  label: string;           // concept_labels_1
  examples: string[];      // concept_examples_1
  steerScale: number;      // typical activation magnitude in embedding units
  frequency: number;       // fraction of reference sentences activating it
}

export const state = {
  datasetName: '',
  dataset: [] as Sentence[],                 // dataset_1
  embeddings: [] as number[][],              // embeddings_1
  positions: [] as [number, number][],       // positions_1
  projection: new Projection(),
  hasCategories: false,
  categoryLabels: [] as string[],            // category_labels_1 (indexed by cluster id)
  categorizing: false,
  // process 4
  referenceSentences: [] as string[],        // reference_sentences_1
  referenceEmbeddings: [] as number[][],     // reference_embeddings_1
  sae: null as SAEModel | null,
  conceptVectors: [] as number[][],          // concept_vectors_1
  concepts: [] as Concept[],
  conceptStatus: { phase: 'idle' as 'idle' | 'embedding' | 'training' | 'matching' | 'labelling' | 'ready' | 'error', progress: 0, info: '' },
  // generated sentence embeddings keyed by generated id (for re-projection / endpoints)
  generatedEmbeddings: new Map<string, number[]>(),
  version: 0, // bumps when a new dataset is loaded so background jobs can abort
};

export function corpusForDecoding(): { text: string; emb: number[] }[] {
  const out = state.dataset.map((s, i) => ({ text: s.text, emb: state.embeddings[i] }));
  state.referenceSentences.forEach((t, i) => { if (state.referenceEmbeddings[i]) out.push({ text: t, emb: state.referenceEmbeddings[i] }); });
  return out;
}
