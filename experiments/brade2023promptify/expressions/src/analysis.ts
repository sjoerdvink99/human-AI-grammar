// Runs the model steps of P9 (model_4 translate) and P13 (model_5 generate~, model_4 match)
// for every image that does not have them yet. Triggered whenever the image set changes.
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { useStore } from './store';
import type { GeneratedImage } from '../shared/types';
import { kmeansAuto, layoutFromProjection, pca2d, scaleLayout } from '../shared/geometry';
import { composeImageModifierSets, extractClusterModifierSets } from '../shared/modifiers';
import type { Point } from '../shared/types';

const inFlight = { embed: new Set<string>(), caption: new Set<string>() };
const listeners = new Set<() => void>();
const errors: string[] = [];
const notify = () => listeners.forEach((l) => l());

export function useAnalysisStatus() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return { embedding: inFlight.embed.size, captioning: inFlight.caption.size, errors };
}

async function run(kind: 'embed' | 'caption', batch: GeneratedImage[], work: () => Promise<void>) {
  batch.forEach((im) => inFlight[kind].add(im.id));
  notify();
  try { await work(); }
  catch (e) { errors.push(`${kind === 'embed' ? 'Embedding' : 'Captioning'} failed: ${(e as Error).message}`); }
  finally { batch.forEach((im) => inFlight[kind].delete(im.id)); notify(); }
}

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Start analysis for images that lack embeddings, captions or keywords. */
export function analyseMissing() {
  const s = useStore.getState();
  errors.length = 0;
  const needEmbed = s.images.filter((im) => !s.imageEmbeddings[im.id] && !inFlight.embed.has(im.id));
  const needCaption = s.images.filter((im) => !s.imageKeywords[im.id] && !inFlight.caption.has(im.id));
  for (const batch of chunks(needEmbed, 4)) {
    void run('embed', batch, async () => {
      const { embeddings } = await api.embed(batch);
      useStore.setState((st) => ({ imageEmbeddings: { ...st.imageEmbeddings, ...embeddings } }));
    });
  }
  for (const batch of chunks(needCaption, 4)) void captionAndMatch(batch);
}

/** P8 / P13: model_5 generate~ (captions) → model_4 match (keywords). Reuses captions already present. */
export function captionAndMatch(batch: GeneratedImage[]) {
  return run('caption', batch, async () => {
    let captions = useStore.getState().imageCaptions;
    const missing = batch.filter((im) => !captions[im.id]);
    if (missing.length) {
      const res = await api.caption(missing);
      useStore.setState((st) => ({ imageCaptions: { ...st.imageCaptions, ...res.captions } }));
      captions = useStore.getState().imageCaptions;
    }
    const { keywords } = await api.match(batch, captions);
    useStore.setState((st) => ({ imageKeywords: { ...st.imageKeywords, ...keywords } }));
  });
}

/** Thumbnail edge length in canvas pixels. */
export const THUMB = 116;

/**
 * P9 tool_3 translate + tool_1 modify, P11 overrides, P12 scale, P10 tool_4 assign,
 * P13 tool_1 compose + extract. Pure derivations of the store.
 */
export function useCanvasModel() {
  const images = useStore((s) => s.images);
  const embeddings = useStore((s) => s.imageEmbeddings);
  const overrides = useStore((s) => s.layoutOverrides);
  const scale = useStore((s) => s.scale);
  const keywords = useStore((s) => s.imageKeywords);
  const canvasSize = useStore((s) => s.canvasSize);

  const embedded = useMemo(() => images.filter((im) => embeddings[im.id]), [images, embeddings]);
  const embKey = embedded.map((im) => im.id).join(',');

  // projected_coordinates_1 → image_layout_1
  const baseLayout = useMemo(() => {
    const vectors = embedded.map((im) => embeddings[im.id]);
    const projected = pca2d(vectors);
    const laid = layoutFromProjection(projected, { width: canvasSize.w, height: Math.max(THUMB * 3, canvasSize.h - 130), size: THUMB }); // keep the bottom strip free for the tray and minimap
    return Object.fromEntries(embedded.map((im, i) => [im.id, laid[i]])) as Record<string, Point>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embKey, canvasSize.w, canvasSize.h]);

  const centroid = useMemo(() => {
    const pts = Object.values(baseLayout);
    if (!pts.length) return { x: canvasSize.w / 2, y: canvasSize.h / 2 };
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  }, [baseLayout, canvasSize]);

  // image_layout_2 (human modify) and image_layout_3 (scale)
  const layout = useMemo(() => {
    const ids = Object.keys(baseLayout);
    const scaled = scaleLayout(ids.map((id) => overrides[id] ?? baseLayout[id]), scale, centroid);
    return Object.fromEntries(ids.map((id, i) => [id, scaled[i]])) as Record<string, Point>;
  }, [baseLayout, overrides, scale, centroid]);

  // cluster_memberships_1*
  const clusters = useMemo(() => {
    const a = kmeansAuto(embedded.map((im) => embeddings[im.id]));
    return Object.fromEntries(embedded.map((im, i) => [im.id, a[i]])) as Record<string, number>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embKey]);

  // image_modifier_sets_1*, cluster_modifier_sets_1*, unique_cluster_modifier_sets_1*
  const modifierSets = useMemo(() => {
    const sets = composeImageModifierSets(images.map((im) => im.id), clusters, keywords);
    return { imageModifierSets: sets, ...extractClusterModifierSets(sets) };
  }, [images, clusters, keywords]);

  /** Inverse of the scale transform, used when the human drags a thumbnail. */
  const toBase = (p: Point): Point => ({ x: centroid.x + (p.x - centroid.x) / scale, y: centroid.y + (p.y - centroid.y) / scale });

  return { layout, clusters, toBase, ...modifierSets };
}
