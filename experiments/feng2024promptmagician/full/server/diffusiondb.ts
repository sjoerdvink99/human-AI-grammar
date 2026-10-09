/**
 * diffusiondb: artifact tabular — local DiffusionDB-like table, its model_2
 * embeddings (database_image_embeddings), and procedural thumbnails for rows
 * (the table has no pixels; thumbnails are rendered deterministically from the prompt).
 */
import { readFileSync } from "node:fs";
import type { DbRow } from "../shared/types";
import { encodeTexts } from "./model2Encode";
import { mulberry32 } from "../shared/tools/rng";
import { buildIdf, modifierPhrases, type Idf } from "../shared/tools/tfidf";

export const diffusiondb: DbRow[] = JSON.parse(readFileSync("data/diffusiondb.json", "utf8"));
export const dbById = new Map(diffusiondb.map((r) => [r.id, r]));
export const dbIdf: Idf = buildIdf(diffusiondb.map((r) => r.prompt));
export const dbModifiers = modifierPhrases(diffusiondb.map((r) => r.prompt));
/** Recommendation weight: subject nouns count less than reusable modifier phrases. */
export const SUBJECT_WEIGHT = 0.35;

export const dbEmbeddingStatus = { done: 0, total: diffusiondb.length, error: "" as string };
let dbEmbeddings: Promise<number[][]> | null = null;

/** database_image_embeddings*: model_2 vectors for every row (cached on disk after first run). */
export function getDbEmbeddings(): Promise<number[][]> {
  if (!dbEmbeddings) {
    dbEmbeddings = encodeTexts(
      diffusiondb.map((r) => r.prompt),
      (d, t) => Object.assign(dbEmbeddingStatus, { done: d, total: t }),
    ).catch((e) => {
      dbEmbeddingStatus.error = String(e.message ?? e);
      dbEmbeddings = null;
      throw e;
    });
  }
  return dbEmbeddings;
}

const PALETTES: [RegExp, string[]][] = [
  [/neon|cyberpunk|vaporwave/, ["#1a0633", "#ff2bd6", "#21e6ff", "#7a2cff"]],
  [/sunset|golden hour|warm|fire|phoenix|flames|desert|autumn/, ["#2b1331", "#ff7b39", "#ffc35a", "#c2385a"]],
  [/night|dark|moody|haunted|moon|storm|space/, ["#0b1026", "#24305e", "#6b7bb8", "#e6e1c5"]],
  [/pastel|cute|whimsical|ghibli|children/, ["#fde2e4", "#cde7f0", "#fff1c1", "#b8e0d2"]],
  [/forest|jungle|garden|sunflower|tree|mushroom|lotus|plants/, ["#173b2a", "#3f8f4f", "#a7d46f", "#f4e285"]],
  [/ocean|underwater|whale|koi|coral|lighthouse|water|rain/, ["#06273d", "#0f6e8c", "#5fc2d6", "#e8f6f8"]],
  [/snow|winter|mountain|cool/, ["#dfe8f2", "#9fb7d1", "#5a7aa3", "#ffffff"]],
  [/muted|sketch|line art|pencil/, ["#efece6", "#b9b3a7", "#6f6a62", "#2e2b27"]],
];

/** Procedural thumbnail for a DB row (deterministic from prompt + seed). */
export function renderThumbnail(row: DbRow): string {
  const p = row.prompt.toLowerCase();
  const rng = mulberry32(row.seed);
  const pal = PALETTES.find(([re]) => re.test(p))?.[1] ?? ["#2d3047", "#e0a458", "#93b7be", "#f1fffa"];
  const lineArt = /line art|sketch|pencil/.test(p);
  const pixel = /pixel|low poly/.test(p);
  const fill = (c: string) => (lineArt ? `fill="none" stroke="${pal[3]}" stroke-width="3"` : `fill="${c}"`);
  const parts: string[] = [];
  parts.push(`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal[0]}"/><stop offset="1" stop-color="${pal[1]}"/></linearGradient></defs>`);
  parts.push(`<rect width="128" height="128" fill="${lineArt ? pal[0] : "url(#g)"}"/>`);
  const horizon = 60 + rng() * 30;
  if (/moon|sun|planet|space|sunset|night|golden/.test(p)) parts.push(`<circle cx="${20 + rng() * 88}" cy="${15 + rng() * 30}" r="${8 + rng() * 12}" ${fill(pal[3])}/>`);
  if (/mountain|landscape|valley|peak|snow|desert/.test(p)) {
    for (let i = 0; i < 3; i++) {
      const x = rng() * 128, w = 40 + rng() * 50, h = 30 + rng() * 40;
      parts.push(`<polygon points="${x - w / 2},${horizon} ${x},${horizon - h} ${x + w / 2},${horizon}" ${fill(pal[2])} opacity="0.9"/>`);
    }
  }
  if (/city|street|station|market|skyline|village|castle|temple|house|cabin/.test(p)) {
    for (let x = 0; x < 128; x += 10 + rng() * 10) {
      const h = 15 + rng() * 45;
      parts.push(`<rect x="${x}" y="${horizon - h}" width="${8 + rng() * 6}" height="${h}" ${fill(pal[2])}/>`);
    }
  }
  parts.push(`<rect y="${horizon}" width="128" height="${128 - horizon}" ${fill(pal[2])} opacity="${lineArt ? 1 : 0.55}"/>`);
  // central figure: subject blob
  const cx = 40 + rng() * 48, cy = horizon - 5 + rng() * 20;
  if (pixel) {
    for (let i = 0; i < 9; i++) parts.push(`<rect x="${cx - 12 + (i % 3) * 8}" y="${cy - 20 + Math.floor(i / 3) * 8}" width="8" height="8" ${fill(i % 2 ? pal[3] : pal[2])}/>`);
  } else {
    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${10 + rng() * 12}" ry="${14 + rng() * 14}" ${fill(pal[3])} opacity="0.92"/>`);
    parts.push(`<circle cx="${cx + (rng() - 0.5) * 8}" cy="${cy - 22}" r="${6 + rng() * 5}" ${fill(pal[3])}/>`);
  }
  const blur = /watercolor|impressionism|ethereal|foggy|bokeh|dreamy/.test(p);
  const body = blur ? `<g filter="url(#b)">${parts.join("")}</g><filter id="b"><feGaussianBlur stdDeviation="1.6"/></filter>` : parts.join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">${body}</svg>`;
}
