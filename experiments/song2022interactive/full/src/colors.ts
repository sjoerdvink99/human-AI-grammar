export const ELEMENT_COLORS: Record<string, string> = {
  C: '#9aa3ad',
  N: '#4a78d6',
  O: '#e0554b',
  S: '#e2b93b',
  Cl: '#3fae6a',
};
export const elementColor = (l: string) => ELEMENT_COLORS[l] ?? '#888';

/** Colours identifying query nodes; a matched node gets the colour of its query node. */
export const QUERY_COLORS = ['#7b3fe4', '#ff7f0e', '#17becf', '#d62798', '#2ca02c', '#8c564b', '#1f3fbf', '#bcbd22', '#e377c2', '#ff3b3b', '#00a37a', '#a05cff'];

export const CATEGORY_COLORS: Record<string, string> = {
  aromatic: '#5b6cf0',
  heterocyclic: '#e8833a',
  fused: '#2fa58c',
  aliphatic: '#c2449a',
};
export const categoryColor = (c: string) => CATEGORY_COLORS[c] ?? '#777';
