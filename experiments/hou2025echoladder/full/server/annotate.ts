// Process 1 — Annotate 3D Asset Library (server side).
// [tool translate] assets -> thumbnails happens in the browser (client/admin.ts) and the PNGs are saved here.
// [model_1 extract]~ thumbnails -> asset_labels.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AssetLabel } from '../shared/types';
import { validateAssetLabel } from '../shared/validate';
import { callModel } from './llm';
import { LABELS_FILE, THUMB_DIR } from './paths';

export function loadAssetLabels(): AssetLabel[] {
  if (!existsSync(LABELS_FILE)) return [];
  return JSON.parse(readFileSync(LABELS_FILE, 'utf8'));
}

function saveAssetLabel(label: AssetLabel) {
  const all = loadAssetLabels().filter((l) => l.assetId !== label.assetId);
  all.push(label);
  all.sort((a, b) => a.assetId.localeCompare(b.assetId));
  writeFileSync(LABELS_FILE, JSON.stringify(all, null, 2));
}

export const thumbnailPath = (assetId: string) => path.join(THUMB_DIR, `${assetId}.png`);

export function saveThumbnail(assetId: string, dataUrl: string) {
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  writeFileSync(thumbnailPath(assetId), Buffer.from(b64, 'base64'));
}

const SYSTEM = `You annotate a library of 3D furniture and decor models for an interior-design VR authoring tool.
Given a rendered thumbnail of one model, you produce a JSON record that is used for retrieval by text similarity.
Categories must be short lowercase nouns, preferably one of: seating, table, bed, storage, lighting, plant, decor, rug, electronics, appliance.`;

/** [model_1 extract]~ thumbnail -> asset_label (one per asset). */
export async function annotateAsset(assetId: string): Promise<AssetLabel> {
  const file = thumbnailPath(assetId);
  if (!existsSync(file)) throw new Error(`no thumbnail for ${assetId}; render thumbnails first`);
  const label = await callModel({
    op: `model_1 extract asset_labels ${assetId}`,
    system: SYSTEM,
    images: [file],
    prompt: `The image shows one 3D model (asset id ${assetId}) on a neutral background, viewed from the front-right at an angle.
Return JSON of the form:
{"name": "<short specific name, e.g. 'wooden dining chair'>",
 "category": "<one lowercase category>",
 "labels": ["<6-10 lowercase descriptive labels: object type synonyms, style, colour, material, typical room, size>"]}`,
    validate: (j) => validateAssetLabel(j, assetId),
  });
  saveAssetLabel(label);
  return label;
}
