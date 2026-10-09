// tool_2 modify — image background removal (deterministic). image_1 → image_2.
import { removeBackground } from './svg.ts';
import type { CandidateImage } from '../shared/types.ts';

export function removeImageBackground(image1: CandidateImage): CandidateImage & { removedLayers: number } {
  const { svg, removed } = removeBackground(image1.svg);
  return { id: `${image1.id}_nobg`, svg, removedLayers: removed };
}
