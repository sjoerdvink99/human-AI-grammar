import type { ChartSpec, DataFact, DataSubset, DocCard, Sketch, SketchType } from '../types';
import { subjectLabel } from './subject';

export const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * Process 1 — [tool_4 compose]: sketch_1 + documentation_1 → documentation_cards_1* (+ sketches_1*).
 * Packs the documentation and its sketch into a card that is appended to the collection.
 */
export function composeCard(
  spec: ChartSpec,
  sketch: Sketch,
  sketchType: SketchType,
  subset: DataSubset,
  facts: DataFact[],
  drafts: string[],
  documentation: string,
): DocCard {
  const subj = subjectLabel(spec, subset.rows);
  return {
    id: uid('card'),
    chartId: spec.id,
    title: `${sketchType === 'line' ? 'Trend' : sketchType === 'region' ? 'Region' : 'Point'}: ${subj}`,
    sketchId: sketch.id,
    sketchType,
    text: documentation,
    drafts,
    facts,
    subsetIndices: subset.indices,
    comparisons: [],
    createdAt: Date.now(),
  };
}
