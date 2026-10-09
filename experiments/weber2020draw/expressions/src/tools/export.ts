import type { DamagedImage, ExportChoice, Mask, Restoration } from '../state/types';
import { createCanvas, imageDataToCanvas, maskToCanvas } from './image';

export const EXPORT_CHOICES: { value: ExportChoice; label: string; hint: string }[] = [
  {
    value: 'png-full',
    label: 'PNG · full resolution',
    hint: 'Original pixels outside the mask; restored pixels (upscaled) inside it.',
  },
  { value: 'png-working', label: 'PNG · working resolution', hint: 'Exactly the generator output.' },
  { value: 'jpeg-full', label: 'JPEG · full resolution', hint: 'Like full-resolution PNG, smaller file.' },
];

export function exportFileName(base: string, choice: ExportChoice): string {
  const ext = choice === 'jpeg-full' ? 'jpg' : 'png';
  const suffix = choice === 'png-working' ? 'restored-working' : 'restored';
  return `${base || 'image'}-${suffix}.${ext}`;
}

/** Builds the canvas that will be encoded for the chosen export option. */
export function renderExport(
  choice: ExportChoice,
  restoration: Restoration,
  mask: Mask,
  damaged: DamagedImage,
): HTMLCanvasElement {
  const restored = imageDataToCanvas(restoration);
  if (choice === 'png-working' || !damaged.original) return restored;

  const { width: W, height: H } = damaged.original;
  // Restoration, upscaled, kept only inside the (slightly dilated, smoothly upscaled) mask.
  const inside = createCanvas(W, H);
  const ictx = inside.getContext('2d')!;
  ictx.imageSmoothingQuality = 'high';
  ictx.drawImage(restored, 0, 0, W, H);
  ictx.globalCompositeOperation = 'destination-in';
  ictx.drawImage(maskToCanvas(mask, 1), 0, 0, W, H);

  const out = createCanvas(W, H);
  const octx = out.getContext('2d')!;
  octx.drawImage(damaged.original, 0, 0);
  octx.drawImage(inside, 0, 0);
  return out;
}

/** [tool execute] — process 4: encode and download the exported_image. */
export async function executeExport(
  choice: ExportChoice,
  restoration: Restoration,
  mask: Mask,
  damaged: DamagedImage,
): Promise<{ fileName: string; bytes: number }> {
  const c = renderExport(choice, restoration, mask, damaged);
  const type = choice === 'jpeg-full' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), type, 0.92),
  );
  const fileName = exportFileName(damaged.name, choice);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, bytes: blob.size };
}
