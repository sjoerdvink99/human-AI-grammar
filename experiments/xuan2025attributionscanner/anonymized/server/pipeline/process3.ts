// Process 3 — inspect a cluster.
// (r14 + r15 + r10 + r1 + r7) -> [human select] -> r16 -> [tool_5 select] -> r17 + r18
// -> [tool_5 translate] -> r19 saliency overlays
import path from 'node:path';
import sharp from 'sharp';
import { imageDir } from '../store.ts';
import { GRID, type Analysis, type DatasetInfo } from '../types.ts';

export interface ClusterImage {
  id: string;
  url: string; // r17
  overlayUrl: string; // r19
  saliency: number[]; // r18
  label: string;
  prediction: string;
  confidence: number;
  correct: boolean;
}

/** [tool_5 select]: images (r17) and saliency maps (r18) of the selected cluster r16. */
export function tool5SelectCluster(a: Analysis, info: DatasetInfo, cluster: number): ClusterImage[] {
  const byId = new Map(info.images.map((im) => [im.id, im]));
  return a.imageIds
    .map((id, i) => ({ id, i }))
    .filter(({ i }) => a.clusters[i] === cluster)
    .map(({ id, i }) => {
      const im = byId.get(id)!;
      return {
        id,
        url: `/images/${info.name}/${im.file}`,
        overlayUrl: `/api/overlay/${info.name}/${a.modelVersion}/${id}.png`,
        saliency: a.saliency[i],
        label: im.label,
        prediction: a.predictions[i],
        confidence: a.confidences[i],
        correct: a.predictions[i] === im.label,
      };
    })
    .sort((x, y) => Number(x.correct) - Number(y.correct) || x.confidence - y.confidence);
}

/** [tool_5 translate]: saliency grid -> heatmap overlay image (r19), rendered as PNG. */
export async function tool5RenderOverlay(info: DatasetInfo, imageId: string, saliency: number[]): Promise<Buffer> {
  const im = info.images.find((x) => x.id === imageId);
  if (!im) throw new Error('unknown image');
  const base = sharp(path.join(imageDir(info.name), im.file));
  const { width = 256, height = 256 } = await base.metadata();
  const rgba = Buffer.alloc(GRID * GRID * 4);
  saliency.forEach((v, c) => {
    // yellow -> red ramp, alpha by intensity
    rgba[c * 4] = 255;
    rgba[c * 4 + 1] = Math.round(220 * (1 - v));
    rgba[c * 4 + 2] = 0;
    rgba[c * 4 + 3] = Math.round(200 * v);
  });
  const heat = await sharp(rgba, { raw: { width: GRID, height: GRID, channels: 4 } })
    .resize(width, height, { kernel: 'cubic' })
    .png()
    .toBuffer();
  return base.modulate({ saturation: 0.35 }).composite([{ input: heat }]).png().toBuffer();
}
