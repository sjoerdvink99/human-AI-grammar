import * as d3 from 'd3';
import type { ClusterAssignment } from '../../shared/types';

const PALETTE = [...d3.schemeTableau10.filter((c) => c !== '#bab0ac'), '#8dd3c7', '#bebada', '#fb8072', '#80b1d3', '#fdb462', '#b3de69', '#fccde5', '#bc80bd', '#ccebc5', '#ffed6f', '#1b9e77', '#d95f02'];
export const OTHER_COLOR = '#b0b0b0';

export interface ClusterInfo {
  byWord: Map<string, ClusterAssignment>;
  color: (word: string) => string;
  clusters: { id: number; label: string; color: string }[];
}

export function clusterInfo(assignments: ClusterAssignment[]): ClusterInfo {
  const byWord = new Map(assignments.map((a) => [a.word, a]));
  const ids = new Map<number, string>();
  for (const a of assignments) ids.set(a.clusterId, a.clusterLabel);
  const colorOf = (id: number, label: string) => (label === 'not in taxonomy' ? OTHER_COLOR : PALETTE[id % PALETTE.length]);
  return {
    byWord,
    color: (w) => {
      const a = byWord.get(w);
      return a ? colorOf(a.clusterId, a.clusterLabel) : OTHER_COLOR;
    },
    clusters: [...ids].sort((a, b) => a[0] - b[0]).map(([id, label]) => ({ id, label, color: colorOf(id, label) })),
  };
}

export const promptShortName = (p: { templateIndex: number; subject: string }) => `T${p.templateIndex + 1}${p.subject ? ' · ' + p.subject : ''}`;
