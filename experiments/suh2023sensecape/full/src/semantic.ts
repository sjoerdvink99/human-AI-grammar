/** Processes 8 and 9: choosing and extracting the semantic level of a response. */
import type { ManualSemanticLevel, SemanticLevel, Turn } from './types';

/** Zoom thresholds for automatic semantic zoom ([tool select]). */
export const ZOOM_THRESHOLDS: { min: number; level: SemanticLevel }[] = [
  { min: 0.9, level: 'full' },
  { min: 0.65, level: 'lines' },
  { min: 0.4, level: 'summary' },
  { min: 0, level: 'keywords' },
];

/** Process 8 [tool select]: zoom_level -> semantic_level. */
export function levelForZoom(zoom: number): SemanticLevel {
  return ZOOM_THRESHOLDS.find((t) => zoom >= t.min)!.level;
}

/** Process 9 overrides process 8 when the user picked a level manually. */
export function effectiveLevel(manual: ManualSemanticLevel, zoom: number): SemanticLevel {
  return manual === 'auto' ? levelForZoom(zoom) : manual;
}

export type DisplayedText =
  | { level: 'full'; paragraphs: string[] }
  | { level: 'lines'; paragraphs: string[] }
  | { level: 'summary'; text: string }
  | { level: 'keywords'; keywords: string[] };

/** [tool extract]: picks displayed_text for a turn at a level; falls back to full text until abstractions exist. */
export function displayedText(turn: Turn, level: SemanticLevel): DisplayedText & { fallback: boolean } {
  const a = turn.abstractions;
  const full = () => ({
    level: 'full' as const,
    paragraphs: turn.response.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
  });
  if (level === 'full') return { ...full(), fallback: false };
  if (!a) return { ...full(), fallback: true };
  if (level === 'lines') return { level, paragraphs: a.lineSummaries, fallback: false };
  if (level === 'summary') return { level, text: a.summary, fallback: false };
  return { level, keywords: a.keywords, fallback: false };
}

export const LEVEL_LABELS: Record<ManualSemanticLevel, string> = {
  auto: 'Auto',
  full: 'Full',
  lines: 'Lines',
  summary: 'Summary',
  keywords: 'Keywords',
};
