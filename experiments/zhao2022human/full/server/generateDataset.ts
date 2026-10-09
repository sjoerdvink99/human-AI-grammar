// Generates a small synthetic image-classification dataset (images + ground_truth_labels)
// in data/images/<class>/*.png. Replace the folder with any dataset of the same layout.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { IMAGES_DIR } from "./paths.ts";

const SIZE = 128;
const PER_CLASS = 18;
const CLASSES = ["circle", "square", "triangle"] as const;

let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];

const PALETTE = ["#d43d3d", "#2f6fd6", "#2e9e4f", "#e0b020", "#8a3fc2", "#f07c22", "#222222", "#f4f4f4"];
const BACKGROUNDS = ["plain", "stripes", "dots", "checker", "gradient", "grass"] as const;

function background(kind: (typeof BACKGROUNDS)[number], a: string, b: string): string {
  switch (kind) {
    case "plain":
      return `<rect width="${SIZE}" height="${SIZE}" fill="${a}"/>`;
    case "stripes":
      return `<defs><pattern id="p" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(${Math.floor(rand() * 4) * 45})"><rect width="12" height="12" fill="${a}"/><rect width="6" height="12" fill="${b}"/></pattern></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#p)"/>`;
    case "dots":
      return `<defs><pattern id="p" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="${a}"/><circle cx="7" cy="7" r="3" fill="${b}"/></pattern></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#p)"/>`;
    case "checker":
      return `<defs><pattern id="p" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="20" height="20" fill="${a}"/><rect width="10" height="10" fill="${b}"/><rect x="10" y="10" width="10" height="10" fill="${b}"/></pattern></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#p)"/>`;
    case "gradient":
      return `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#g)"/>`;
    case "grass": {
      let s = `<rect width="${SIZE}" height="${SIZE}" fill="#3d7a35"/>`;
      for (let i = 0; i < 160; i++) {
        const x = rand() * SIZE, y = rand() * SIZE;
        s += `<line x1="${x}" y1="${y}" x2="${x + (rand() - 0.5) * 6}" y2="${y - 4 - rand() * 6}" stroke="${rand() > 0.5 ? "#5fae4b" : "#25521f"}" stroke-width="1.5"/>`;
      }
      return s;
    }
  }
}

function shape(cls: (typeof CLASSES)[number], hard: boolean, fill: string): string {
  const r = hard && rand() < 0.5 ? 10 + rand() * 8 : 26 + rand() * 18; // hard: tiny objects
  const off = hard && rand() < 0.4 ? r * 0.9 : 0; // hard: partially out of frame
  const cx = off ? (rand() < 0.5 ? r * 0.2 : SIZE - r * 0.2) : r + 6 + rand() * (SIZE - 2 * r - 12);
  const cy = r + 6 + rand() * (SIZE - 2 * r - 12);
  const stroke = hard ? "" : `stroke="#000" stroke-opacity="0.35" stroke-width="2"`;
  if (cls === "circle") {
    const ry = hard ? r * (0.55 + rand() * 0.3) : r; // hard: squashed ellipse
    return `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${ry}" fill="${fill}" ${stroke}/>`;
  }
  if (cls === "square") {
    const rot = hard ? 45 : Math.floor(rand() * 20) - 10; // hard: diamond orientation
    const rx = hard && rand() < 0.5 ? r * 0.6 : 0; // hard: rounded corners
    return `<rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" rx="${rx}" transform="rotate(${rot} ${cx} ${cy})" fill="${fill}" ${stroke}/>`;
  }
  const h = hard ? r * 0.7 : r; // hard: flat triangle
  return `<polygon points="${cx},${cy - h} ${cx + r},${cy + h} ${cx - r},${cy + h}" transform="rotate(${hard ? 180 : 0} ${cx} ${cy})" fill="${fill}" ${stroke}/>`;
}

async function main() {
  fs.rmSync(IMAGES_DIR, { recursive: true, force: true });
  for (const cls of CLASSES) {
    fs.mkdirSync(path.join(IMAGES_DIR, cls), { recursive: true });
    for (let i = 0; i < PER_CLASS; i++) {
      const hard = i % 3 === 0;
      const bgKind = pick(BACKGROUNDS);
      const a = pick(PALETTE), b = pick(PALETTE);
      // hard cases: object colour close to the background colour (low contrast)
      const fill = hard && rand() < 0.5 ? a : pick(PALETTE.filter((c) => c !== a));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${background(bgKind, a, b)}${shape(cls, hard, fill)}</svg>`;
      await sharp(Buffer.from(svg)).png().toFile(path.join(IMAGES_DIR, cls, `${cls}_${String(i).padStart(2, "0")}.png`));
    }
  }
  console.log(`wrote ${CLASSES.length * PER_CLASS} images to ${IMAGES_DIR}`);
}

main();
