import type { ObjectTemplate } from '../../shared/types.ts';

/** r1*: the collection of spatial object templates the user composes from */
export const PALETTE: ObjectTemplate[] = [
  { kind: 'sky', label: 'sky', w: 640, h: 200, color: '#7fb8e6' },
  { kind: 'ground', label: 'ground', w: 640, h: 140, color: '#8cc47a' },
  { kind: 'sun', label: 'sun', w: 90, h: 90, color: '#f5c542' },
  { kind: 'moon', label: 'moon', w: 70, h: 70, color: '#d9d9c3' },
  { kind: 'cloud', label: 'cloud', w: 150, h: 60, color: '#c9d6e3' },
  { kind: 'mountain', label: 'mountain', w: 260, h: 170, color: '#8a7f99' },
  { kind: 'tree', label: 'tree', w: 90, h: 160, color: '#3f8f4f' },
  { kind: 'house', label: 'house', w: 160, h: 140, color: '#c9775a' },
  { kind: 'person', label: 'person', w: 50, h: 120, color: '#e08bb0' },
  { kind: 'animal', label: 'dog', w: 90, h: 60, color: '#a0703f' },
  { kind: 'car', label: 'car', w: 150, h: 70, color: '#d94f4f' },
  { kind: 'water', label: 'lake', w: 260, h: 80, color: '#4f8fd9' },
  { kind: 'object', label: 'object', w: 100, h: 100, color: '#999999' },
];
