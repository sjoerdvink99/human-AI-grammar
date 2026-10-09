// Deterministic tool_1 operations of the design.
import {
  FEED_H,
  FEED_W,
  SCENE_H,
  SCENE_W,
  type Background,
  type CompositionSettings,
  type FgObject,
  type Participant,
  type PromptDetails,
  type Region,
  type VideoLayout,
} from './types';

/** normalised slot width for a 4:3 slot of normalised height h on the 16:9 scene */
export const slotW = (h: number) => (h * SCENE_H * (FEED_W / FEED_H)) / SCENE_W;

export type LayoutPreset = 'row' | 'table' | 'stage';

export function layoutPreset(kind: LayoutPreset, ids: string[]): VideoLayout {
  const n = Math.max(ids.length, 1);
  if (kind === 'stage') {
    // first participant large in the centre, others smaller at the sides
    return constrainLayout(
      ids.map((id, i) => {
        if (i === 0) {
          const h = 0.62;
          return { participantId: id, x: 0.5 - slotW(h) / 2, y: 1 - h, w: slotW(h), h };
        }
        const h = 0.4;
        const side = i % 2 ? -1 : 1;
        const k = Math.ceil(i / 2);
        const cx = 0.5 + side * (0.2 + 0.15 * k);
        return { participantId: id, x: cx - slotW(h) / 2, y: 1 - h - 0.06, w: slotW(h), h };
      }),
    );
  }
  // slot boxes may overlap a little: the person occupies the middle of each 4:3 slot
  const h = Math.min(0.62, 1.4 / (n * slotW(1)));
  const w = slotW(h);
  const step = n > 1 ? (1 - w) / (n - 1) : 0;
  const x0 = n > 1 ? 0 : (1 - w) / 2;
  return constrainLayout(
    ids.map((id, i) => {
      const stagger = kind === 'table' ? (i % 2 ? 0.07 : 0) : 0;
      const hh = h * (1 - stagger);
      return { participantId: id, x: x0 + i * step + (w - slotW(hh)) / 2, y: 1 - hh - stagger, w: slotW(hh), h: hh };
    }),
  );
}

/** P6 tool_1 modify: video_layout_2 -> video_layout_3. Keeps slots 4:3, inside the scene, and non-overlapping. */
export function constrainLayout(layout: VideoLayout): VideoLayout {
  const out = layout.map((s) => {
    const h = Math.max(0.15, Math.min(0.9, s.h));
    const w = slotW(h);
    const cx = s.x + s.w / 2;
    let x = cx - w / 2;
    let y = s.y + (s.h - h);
    x = Math.max(0, Math.min(1 - w, x));
    y = Math.max(0, Math.min(1 - h, y));
    return { ...s, x, y, w, h };
  });
  // resolve heavy horizontal overlap by pushing apart (people may overlap a bit, not fully)
  const order = [...out].sort((a, b) => a.x - b.x);
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1];
    const b = order[i];
    const minDist = Math.min(a.w, b.w) * 0.45;
    if (b.x - a.x < minDist) b.x = Math.min(1 - b.w, a.x + minDist);
  }
  return out;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('could not load image'));
    img.src = src;
  });
}

export async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImage(url);
  const c = canvas(w, h);
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  return c;
}

/** Feathered rectangular alpha mask of size w x h */
function featherMask(w: number, h: number, feather: number) {
  const m = canvas(w, h);
  const ctx = m.getContext('2d')!;
  const f = Math.max(0, feather);
  ctx.filter = f ? `blur(${f / 2}px)` : 'none';
  ctx.fillStyle = '#fff';
  ctx.fillRect(f, f, w - 2 * f, h - 2 * f);
  return m;
}

/**
 * P2 tool_1 translate: video_backgrounds_2* + video_layout_1 + composition_settings_1 -> masked_backgrounds_1*
 * Each background is placed in its participant's slot on the scene canvas with a feathered mask.
 * Also returns the composite the image model sees (magenta = empty).
 */
export async function maskBackgrounds(
  backgrounds: Background[],
  layout: VideoLayout,
  settings: CompositionSettings,
): Promise<{ masked: { participantId: string; canvas: HTMLCanvasElement }[]; composite: string }> {
  const masked: { participantId: string; canvas: HTMLCanvasElement }[] = [];
  for (const bg of backgrounds) {
    const slot = layout.find((s) => s.participantId === bg.participantId);
    if (!slot) continue;
    const img = await loadImage(bg.image);
    const sw = Math.round(slot.w * SCENE_W);
    const sh = Math.round(slot.h * SCENE_H);
    const piece = canvas(sw, sh);
    const p = piece.getContext('2d')!;
    p.drawImage(img, 0, 0, sw, sh);
    p.globalCompositeOperation = 'destination-in';
    p.drawImage(featherMask(sw, sh, settings.feather), 0, 0);
    const full = canvas(SCENE_W, SCENE_H);
    full.getContext('2d')!.drawImage(piece, Math.round(slot.x * SCENE_W), Math.round(slot.y * SCENE_H));
    masked.push({ participantId: bg.participantId, canvas: full });
  }
  const comp = canvas(SCENE_W, SCENE_H);
  const c = comp.getContext('2d')!;
  c.fillStyle = '#ff00ff';
  c.fillRect(0, 0, SCENE_W, SCENE_H);
  for (const m of masked) c.drawImage(m.canvas, 0, 0);
  return { masked, composite: comp.toDataURL('image/png') };
}

/** P2/P3/P4 tool_1 compose: prompt_details -> generation_prompt / image_prompt / restyle_prompt */
export function composePrompt(d: PromptDetails, lead?: string): string {
  const parts = [
    lead ? `${lead}.` : '',
    `Setting: ${d.setting}`,
    d.objects.length ? `Include: ${d.objects.join(', ')}.` : '',
    `Lighting: ${d.lighting}.`,
    `Colours: ${d.colors}.`,
    `Style: ${d.style}.`,
    `Mood: ${d.mood}.`,
  ];
  return parts.filter(Boolean).join('\n');
}

/** model_5 output (polygons) -> foreground_objects*: cut each polygon out of the environment */
export async function cutObjects(
  environment: string,
  objects: { label: string; polygon: [number, number][] }[],
): Promise<FgObject[]> {
  const img = await loadImage(environment);
  return objects.map((o) => {
    const c = canvas(SCENE_W, SCENE_H);
    const ctx = c.getContext('2d')!;
    ctx.beginPath();
    o.polygon.forEach(([x, y], i) => (i ? ctx.lineTo(x * SCENE_W, y * SCENE_H) : ctx.moveTo(x * SCENE_W, y * SCENE_H)));
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(img, 0, 0, SCENE_W, SCENE_H);
    ctx.restore();
    return { label: o.label, polygon: o.polygon, image: c };
  });
}

/** tool_1 compose: environment + participants (by layout) + foreground objects -> scene (drawn live) */
export function composeScene(
  ctx: CanvasRenderingContext2D,
  environment: HTMLImageElement | null,
  participants: Participant[],
  layout: VideoLayout,
  fg: FgObject[],
) {
  ctx.clearRect(0, 0, SCENE_W, SCENE_H);
  if (environment) ctx.drawImage(environment, 0, 0, SCENE_W, SCENE_H);
  else {
    ctx.fillStyle = '#1d2230';
    ctx.fillRect(0, 0, SCENE_W, SCENE_H);
  }
  // farther slots (higher up) first
  const slots = [...layout].sort((a, b) => a.y + a.h - (b.y + b.h));
  for (const s of slots) {
    const p = participants.find((q) => q.id === s.participantId);
    if (!p) continue;
    ctx.drawImage(p.cutout, s.x * SCENE_W, s.y * SCENE_H, s.w * SCENE_W, s.h * SCENE_H);
  }
  for (const o of fg) ctx.drawImage(o.image, 0, 0);
}

/** Inpainting semantics for model_2 modify (P1): keep original pixels outside the hole. */
export async function fillHole(original: string, filled: HTMLCanvasElement, hole: HTMLCanvasElement) {
  const out = canvas(FEED_W, FEED_H);
  const o = out.getContext('2d')!;
  // hard version of the hole: every pixel that was even partly removed (and painted magenta)
  const hard = canvas(FEED_W, FEED_H);
  const hctx = hard.getContext('2d')!;
  hctx.drawImage(hole, 0, 0);
  const id = hctx.getImageData(0, 0, FEED_W, FEED_H);
  for (let i = 3; i < id.data.length; i += 4) id.data[i] = id.data[i] > 8 ? 255 : 0;
  hctx.putImageData(id, 0, 0);
  const patch = canvas(FEED_W, FEED_H);
  const p = patch.getContext('2d')!;
  p.drawImage(filled, 0, 0);
  p.globalCompositeOperation = 'destination-in';
  p.drawImage(hard, 0, 0);
  // a slightly wider, soft second pass hides the seam
  const soft = canvas(FEED_W, FEED_H);
  const s = soft.getContext('2d')!;
  s.filter = 'blur(3px)';
  s.drawImage(hard, 0, 0);
  s.filter = 'none';
  s.globalCompositeOperation = 'source-in';
  s.drawImage(filled, 0, 0);
  p.globalCompositeOperation = 'destination-over';
  p.drawImage(soft, 0, 0);
  o.drawImage(await loadImage(original), 0, 0, FEED_W, FEED_H);
  o.drawImage(patch, 0, 0);
  return out.toDataURL('image/png');
}

/** Blend the masked backgrounds back over a generated environment (composition_settings.preserveBackgrounds). */
export function overlayBackgrounds(env: HTMLCanvasElement, masked: { canvas: HTMLCanvasElement }[], amount: number) {
  const ctx = env.getContext('2d')!;
  ctx.globalAlpha = Math.max(0, Math.min(1, amount));
  for (const m of masked) ctx.drawImage(m.canvas, 0, 0);
  ctx.globalAlpha = 1;
  return env.toDataURL('image/png');
}

/** Image with the edit region outlined, so model_4 can see what was selected. */
export async function outlineRegion(environment: string, r: Region) {
  const c = canvas(SCENE_W, SCENE_H);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(await loadImage(environment), 0, 0, SCENE_W, SCENE_H);
  ctx.strokeStyle = '#00ffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  return c.toDataURL('image/png');
}

/** Paste model_4's region patch into the environment with soft edges. */
export async function pasteRegion(environment: string, patch: HTMLCanvasElement, r: Region) {
  const c = canvas(SCENE_W, SCENE_H);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(await loadImage(environment), 0, 0, SCENE_W, SCENE_H);
  const soft = canvas(patch.width, patch.height);
  const s = soft.getContext('2d')!;
  s.drawImage(patch, 0, 0);
  s.globalCompositeOperation = 'destination-in';
  s.drawImage(featherMask(patch.width, patch.height, Math.min(16, patch.width / 8, patch.height / 8)), 0, 0);
  ctx.drawImage(soft, r.x, r.y);
  return c.toDataURL('image/png');
}

/** Normalise any image (uploaded file, URL) to a SCENE_W x SCENE_H PNG data URL (cover fit). */
export async function toSceneImage(src: string) {
  const img = await loadImage(src);
  const c = canvas(SCENE_W, SCENE_H);
  const s = Math.max(SCENE_W / img.naturalWidth, SCENE_H / img.naturalHeight);
  const w = img.naturalWidth * s;
  const h = img.naturalHeight * s;
  c.getContext('2d')!.drawImage(img, (SCENE_W - w) / 2, (SCENE_H - h) / 2, w, h);
  return c.toDataURL('image/png');
}
