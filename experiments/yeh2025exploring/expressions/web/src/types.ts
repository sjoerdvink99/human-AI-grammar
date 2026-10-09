export type Pos = [number, number];
export type OutputKind = 'concept' | 'interpolation' | 'llm';

export interface Concept { id: number; label: string; examples: string[]; freq: number }
export interface SuggestedConcept { id: number; label: string; activation: number }
export interface ConceptSetting { id: number; label: string; strength: number }
export interface Filter { text: string; regex: boolean; clusters: number[] }

/** One curated output item (curated_*_sentences). */
export interface OutputItem { text: string; original: string; pos: Pos; kept: boolean }

/** One round of a generation flow, with its result plot overlay (processes 8–10). */
export interface OutputRound {
  id: number;
  kind: OutputKind;
  sourceIndex: number;
  description: string; // what produced it (concepts, endpoint, prompt)
  inverted?: { text: string; similarity: number }[];
  items: OutputItem[];
  visible: boolean;
}

export const KIND_COLOR: Record<OutputKind, string> = {
  concept: '#d9480f',
  interpolation: '#7048e8',
  llm: '#2b8a3e',
};
export const KIND_NAME: Record<OutputKind, string> = {
  concept: 'Concept edit',
  interpolation: 'Interpolation',
  llm: 'LLM prompt',
};
export const CLUSTER_COLORS = ['#4c6ef5', '#f59f00', '#12b886', '#e64980', '#15aabf', '#82c91e', '#be4bdb', '#fd7e14', '#868e96', '#20c997', '#fab005', '#5c7cfa', '#ff6b6b', '#94d82d', '#cc5de8', '#339af0', '#f76707', '#0ca678', '#d6336c', '#495057'];
