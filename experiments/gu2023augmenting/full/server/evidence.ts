// Process 4 — [tool compose]: selected_cell_1 + scan_1 + mitosis_scores_1* -> evidence_card_1
// The card holds the classification probability, a confidence level, and a saliency map.
// The CLI model exposes no gradients, so the saliency map is computed deterministically from
// the hematoxylin (dark chromatin) signal around the detection, weighted by distance to it.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { EvidenceCard, MitosisDetection } from '../shared/types';
import { scanDir } from './store';

const CROP = 96;
const OUT = 288;

export function confidenceLevel(p: number): EvidenceCard['confidence'] {
  const d = Math.abs(p - 0.5);
  return d >= 0.35 ? 'high' : d >= 0.2 ? 'medium' : 'low';
}

function jet(v: number): [number, number, number] {
  const r = Math.max(0, Math.min(1, 1.5 - Math.abs(4 * v - 3)));
  const g = Math.max(0, Math.min(1, 1.5 - Math.abs(4 * v - 2)));
  const b = Math.max(0, Math.min(1, 1.5 - Math.abs(4 * v - 1)));
  return [r * 255, g * 255, b * 255];
}

export async function composeEvidenceCard(scanId: string, cell: MitosisDetection): Promise<EvidenceCard> {
  const dir = scanDir(scanId);
  const evDir = path.join(dir, 'evidence');
  await fs.mkdir(evDir, { recursive: true });
  const meta = await sharp(path.join(dir, 'scan.png')).metadata();
  const left = Math.max(0, Math.min(meta.width! - CROP, Math.round(cell.x - CROP / 2)));
  const top = Math.max(0, Math.min(meta.height! - CROP, Math.round(cell.y - CROP / 2)));
  const crop = sharp(path.join(dir, 'scan.png')).extract({ left, top, width: CROP, height: CROP });
  const cropFile = path.join(evDir, `${cell.id}-crop.png`);
  await crop.clone().resize(OUT, OUT, { kernel: 'cubic' }).png().toFile(cropFile);

  const { data } = await crop.clone().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = CROP * CROP;
  const sal = new Float32Array(n);
  const cx = cell.x - left;
  const cy = cell.y - top;
  let max = 1e-6;
  for (let i = 0; i < n; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    const hema = Math.max(0, 200 - lum) / 200; // darkness
    const blueish = Math.max(0, b - r) / 120; // hematoxylin hue
    const x = i % CROP;
    const y = Math.floor(i / CROP);
    const w = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * 18 ** 2));
    sal[i] = (hema ** 2 + 0.3 * blueish) * w;
    max = Math.max(max, sal[i]);
  }
  const overlay = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const v = sal[i] / max;
    const [r, g, b] = jet(v);
    const a = 0.25 + 0.6 * v;
    overlay[i * 3] = data[i * 3] * (1 - a) + r * a;
    overlay[i * 3 + 1] = data[i * 3 + 1] * (1 - a) + g * a;
    overlay[i * 3 + 2] = data[i * 3 + 2] * (1 - a) + b * a;
  }
  const salFile = path.join(evDir, `${cell.id}-saliency.png`);
  await sharp(overlay, { raw: { width: CROP, height: CROP, channels: 3 } }).blur(1.2).resize(OUT, OUT, { kernel: 'cubic' }).png().toFile(salFile);

  return {
    cellId: cell.id,
    probability: cell.probability,
    confidence: confidenceLevel(cell.probability),
    cropUrl: `/files/${scanId}/evidence/${cell.id}-crop.png`,
    saliencyUrl: `/files/${scanId}/evidence/${cell.id}-saliency.png`,
    modelNote: cell.note,
  };
}
