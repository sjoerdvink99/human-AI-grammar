import type { Melody, Note } from '../shared/types.ts';

const m = (name: string, length: number, triples: number[][]): Melody => ({
  name,
  length,
  notes: triples.map(([pitch, start, duration]): Note => ({ pitch, start, duration })),
});

/** Original short motifs offered as starting primers (2 bars each). */
export const DEMO_PRIMERS: Melody[] = [
  m('Rising motif (C major)', 32, [
    [60, 0, 2], [62, 2, 2], [64, 4, 4], [67, 8, 4], [65, 12, 2], [64, 14, 2], [62, 16, 4], [60, 20, 2], [64, 22, 2], [62, 24, 8],
  ]),
  m('Lament (D minor)', 32, [
    [62, 0, 4], [65, 4, 2], [64, 6, 2], [62, 8, 6], [61, 14, 2], [62, 16, 2], [64, 18, 2], [65, 20, 4], [69, 24, 4], [67, 28, 4],
  ]),
  m('Syncopated riff (G mixolydian)', 32, [
    [67, 0, 3], [67, 3, 3], [65, 6, 2], [67, 8, 2], [70, 10, 4], [67, 14, 2], [62, 16, 3], [65, 19, 3], [67, 22, 2], [72, 24, 4], [70, 28, 4],
  ]),
  m('Bass line (A minor)', 32, [
    [45, 0, 4], [48, 4, 2], [52, 6, 2], [50, 8, 4], [47, 12, 4], [45, 16, 2], [43, 18, 2], [41, 20, 4], [40, 24, 8],
  ]),
];
