import { END, OTHER, START } from '../shared/types.ts';

const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#b07aa1', '#edc948', '#ff9da7', '#9c755f', '#86bcb6', '#d37295', '#a0cbe8'];

export function stateColor(state: string, vocab: string[]): string {
  if (state === OTHER) return '#bab0ac';
  if (state === START || state === END) return '#333';
  const i = vocab.indexOf(state);
  return PALETTE[(i < 0 ? state.length : i) % PALETTE.length];
}
