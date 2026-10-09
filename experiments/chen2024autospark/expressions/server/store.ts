// JSON-file persistence for the single session, media files and the embedding cache.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { CarImage, Session } from '../shared/types.ts';
import { renderCarSvg } from './carSvg.ts';
import { SEED_CARS, seedFeedback } from './seed.ts';

export const DATA_DIR = resolve(process.env.DATA_DIR ?? 'data');
export const MEDIA_DIR = join(DATA_DIR, 'media');
mkdirSync(MEDIA_DIR, { recursive: true });

const SESSION_FILE = join(DATA_DIR, 'session.json');
const EMB_FILE = join(DATA_DIR, 'embeddings.json');

export function seedSession(): Session {
  const carImages: CarImage[] = SEED_CARS.map((c) => {
    writeFileSync(join(MEDIA_DIR, `${c.id}.svg`), renderCarSvg(c.spec));
    return { id: c.id, name: c.name, src: `/media/${c.id}.svg`, kind: 'dataset', spec: c.spec };
  });
  return {
    feedback: seedFeedback(),
    carImages,
    kansei: { kanseiWords1: [], kanseiWords2: [], kanseiWords3: [], kanseiWords4: [] },
    semanticNetwork: null,
    thinkingMap: null,
    thinkingMapHistory: [],
    focusWord: null,
    lastExpansion: null,
    kanseiPath: [],
    kanseiPathNode: null,
    recommendedImages: [],
    features: [],
    candidateFeatures: [],
    importedFeatureSelection: [],
    suggestedPrompt: null,
    promptHistory: [],
    generatedImages: [],
    uploadedImages: [],
  };
}

let session: Session = existsSync(SESSION_FILE) ? JSON.parse(readFileSync(SESSION_FILE, 'utf8')) : seedSession();
for (const c of SEED_CARS) writeFileSync(join(MEDIA_DIR, `${c.id}.svg`), renderCarSvg(c.spec)); // keep seed media present

export function getSession(): Session { return session; }
export function setSession(s: Session) { session = s; save(); }
export function save() { writeFileSync(SESSION_FILE, JSON.stringify(session, null, 1)); }

// ---- embedding cache (key: "word:<w>", "image:<id>", "masked:<id>:<cell>") ----
let emb: Record<string, number[]> = existsSync(EMB_FILE) ? JSON.parse(readFileSync(EMB_FILE, 'utf8')) : {};
export const embeddings = {
  get: (k: string) => emb[k],
  set: (k: string, v: number[]) => { emb[k] = v; },
  flush: () => writeFileSync(EMB_FILE, JSON.stringify(emb)),
};

// ---- media ----
export function mediaPath(src: string): string { return join(MEDIA_DIR, src.replace(/^\/media\//, '')); }
export function readSvg(img: CarImage): string | null {
  return img.src.endsWith('.svg') ? readFileSync(mediaPath(img.src), 'utf8') : null;
}
export function allImages(s: Session = session): CarImage[] {
  return [...s.carImages, ...s.uploadedImages, ...s.generatedImages];
}
export function findImage(id: string): CarImage {
  const img = allImages().find((i) => i.id === id);
  if (!img) throw new Error(`unknown image ${id}`);
  return img;
}
