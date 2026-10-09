// [tool_2 match] segments × labeled_examples -> matches, and [tool_2 assign] matches -> labels.
import type { Label, LabeledExample, SegmentInfo, SegmentLabel, SegmentMatch } from '../../shared/types.ts';

export const K_NEIGHBORS = 5;

export function matchSegments(segments: SegmentInfo[], examples: LabeledExample[], k = K_NEIGHBORS): SegmentMatch[] {
  if (!examples.length) throw new Error('No labelled examples available');
  const d = examples[0].features.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const e of examples) e.features.forEach((v, i) => (mean[i] += v / examples.length));
  for (const e of examples) e.features.forEach((v, i) => (std[i] += (v - mean[i]) ** 2 / examples.length));
  for (let i = 0; i < d; i++) std[i] = Math.max(Math.sqrt(std[i]), 0.02);
  const z = (f: number[]) => f.map((v, i) => (v - mean[i]) / std[i]);
  const ex = examples.map((e) => ({ e, z: z(e.features) }));

  return segments.map((s) => {
    const zs = z(s.features);
    const ranked = ex
      .map(({ e, z: ze }) => ({ e, dist: Math.sqrt(ze.reduce((acc, v, i) => acc + (v - zs[i]) ** 2, 0)) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, k);
    return {
      segmentId: s.id,
      neighbors: ranked.map(({ e, dist }) => ({ exampleId: e.id, source: e.source, part: e.part, label: e.label, distance: round(dist) })),
    };
  });
}

export function assignLabels(matches: SegmentMatch[]): SegmentLabel[] {
  return matches.map((m) => {
    const votes: Record<Label, number> = { functional: 0, aesthetic: 0 };
    for (const n of m.neighbors) votes[n.label] += 1 / (n.distance + 0.1);
    const total = votes.functional + votes.aesthetic || 1;
    const label: Label = votes.functional >= votes.aesthetic ? 'functional' : 'aesthetic';
    return { segmentId: m.segmentId, label, confidence: round(votes[label] / total), source: 'auto' };
  });
}

const round = (x: number) => Math.round(x * 1000) / 1000;
