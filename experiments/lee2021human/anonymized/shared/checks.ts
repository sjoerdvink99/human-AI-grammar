// The fixed set of check categories that r11 (selection categorical) and r18 draw from.
import type { Fix } from './types';

export const CHECK_IDS = [
  'color_cardinality',
  'overplotting',
  'zero_baseline',
  'mark_type_fit',
  'label_readability',
  'titling',
  'aspect_ratio',
  'category_overload',
  'pie_slices',
  'color_scheme',
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export interface CheckInfo {
  id: CheckId;
  title: string;
  description: string;
  /** Suggested fixes shown in the fix form (process 4, human specify). */
  suggestions: { label: string; fix: Fix }[];
}

export const CHECKS: Record<CheckId, CheckInfo> = {
  color_cardinality: {
    id: 'color_cardinality',
    title: 'Color categories',
    description: 'A nominal color encoding should use few distinct categories (≤ 8).',
    suggestions: [
      { label: 'Remove color encoding', fix: { op: 'remove', path: 'encoding.color' } },
      { label: 'Use a 20-color scheme', fix: { op: 'set', path: 'encoding.color.scale.scheme', value: 'tableau20' } },
    ],
  },
  overplotting: {
    id: 'overplotting',
    title: 'Overplotting',
    description: 'Too many marks in the plotting area hide the distribution.',
    suggestions: [
      { label: 'Set mark opacity 0.3', fix: { op: 'set', path: 'mark', value: { type: 'point', opacity: 0.3, filled: true } } },
      { label: 'Use a binned heatmap (rect)', fix: { op: 'set', path: 'mark', value: 'rect' } },
    ],
  },
  zero_baseline: {
    id: 'zero_baseline',
    title: 'Zero baseline',
    description: 'Bar and area charts must start their quantitative axis at zero.',
    suggestions: [
      { label: 'Remove y scale override', fix: { op: 'remove', path: 'encoding.y.scale' } },
      { label: 'Force y zero', fix: { op: 'set', path: 'encoding.y.scale.zero', value: true } },
    ],
  },
  mark_type_fit: {
    id: 'mark_type_fit',
    title: 'Mark fits data types',
    description: 'The mark should match field types (e.g. no line over unordered categories).',
    suggestions: [
      { label: 'Use bar mark', fix: { op: 'set', path: 'mark', value: 'bar' } },
      { label: 'Use line mark', fix: { op: 'set', path: 'mark', value: 'line' } },
      { label: 'Use point mark', fix: { op: 'set', path: 'mark', value: 'point' } },
    ],
  },
  label_readability: {
    id: 'label_readability',
    title: 'Label readability',
    description: 'Axis labels should fit without overlapping.',
    suggestions: [
      { label: 'Rotate x labels −45°', fix: { op: 'set', path: 'encoding.x.axis.labelAngle', value: -45 } },
      { label: 'Swap to horizontal bars (y nominal)', fix: { op: 'swap', path: 'encoding.x', value: 'encoding.y' } },
    ],
  },
  titling: {
    id: 'titling',
    title: 'Titles',
    description: 'The chart should have a title and descriptive axis titles.',
    suggestions: [{ label: 'Add a chart title', fix: { op: 'set', path: 'title', value: 'Untitled chart' } }],
  },
  aspect_ratio: {
    id: 'aspect_ratio',
    title: 'Aspect ratio',
    description: 'Width/height should be between 1:3 and 4:1.',
    suggestions: [
      { label: 'Width 400', fix: { op: 'set', path: 'width', value: 400 } },
      { label: 'Height 300', fix: { op: 'set', path: 'height', value: 300 } },
    ],
  },
  category_overload: {
    id: 'category_overload',
    title: 'Category overload',
    description: 'An axis with more than ~30 categories becomes unreadable.',
    suggestions: [
      { label: 'Sort categories by value', fix: { op: 'set', path: 'encoding.x.sort', value: '-y' } },
    ],
  },
  pie_slices: {
    id: 'pie_slices',
    title: 'Pie slices',
    description: 'Pie/donut charts work only with a handful (≤ 5) of slices.',
    suggestions: [{ label: 'Use bar mark', fix: { op: 'set', path: 'mark', value: 'bar' } }],
  },
  color_scheme: {
    id: 'color_scheme',
    title: 'Color scheme',
    description: 'Quantitative color should use a perceptually ordered scheme, not a rainbow.',
    suggestions: [
      { label: 'Use viridis', fix: { op: 'set', path: 'encoding.color.scale.scheme', value: 'viridis' } },
      { label: 'Use blues', fix: { op: 'set', path: 'encoding.color.scale.scheme', value: 'blues' } },
    ],
  },
};

export function isCheckId(x: unknown): x is CheckId {
  return typeof x === 'string' && (CHECK_IDS as readonly string[]).includes(x);
}
