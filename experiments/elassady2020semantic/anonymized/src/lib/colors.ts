const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f', '#ff9da7', '#bab0ac'];

export function clusterColor(id: number): string {
  return PALETTE[((id % PALETTE.length) + PALETTE.length) % PALETTE.length];
}

const CONCEPT = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#a5f3fc', '#fed7aa', '#d9f99d', '#fbcfe8', '#e5e7eb'];
export function conceptColor(index: number): string {
  return CONCEPT[index % CONCEPT.length];
}
