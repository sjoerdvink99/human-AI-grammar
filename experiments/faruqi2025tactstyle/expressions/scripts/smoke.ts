/**
 * Headless walk-through of the model steps against a running server (npm run server):
 * process 1 [model train] on public/training, then [model generate]~ for one texture.
 * Usage: npx tsx scripts/smoke.ts [--skip-train]
 */
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import type { Grid } from "../shared/types.ts";
import { resample, gridToDigits } from "../shared/grid.ts";

const API = process.env.API ?? "http://localhost:8787";
function lum(file: string, size: number): Grid {
  const png = PNG.sync.read(fs.readFileSync(file));
  const full: number[] = [];
  for (let i = 0; i < png.width * png.height; i++) full.push((0.2126 * png.data[i * 4] + 0.7152 * png.data[i * 4 + 1] + 0.0722 * png.data[i * 4 + 2]) / 255);
  return resample({ size: png.width, data: full }, size);
}
const post = async (url: string, body: unknown) => {
  const r = await fetch(API + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};

const dir = path.resolve("public/training");
if (!process.argv.includes("--skip-train")) {
  const names = fs.readdirSync(dir).filter((f) => f.endsWith("_texture.png")).map((f) => f.replace("_texture.png", ""));
  const pairs = names.map((n) => ({ name: n, texture: lum(path.join(dir, `${n}_texture.png`), 32), height: lum(path.join(dir, `${n}_height.png`), 32) }));
  const { spec } = await (await fetch(API + "/api/modified-vae")).json();
  console.time("train");
  const { weights } = await post("/api/train", { modifiedVae: spec, pairs, epochs: 2 });
  console.timeEnd("train");
  console.log(weights);
}
const { weights } = await (await fetch(API + "/api/weights")).json();
const texFile = path.resolve("public/textures/scales.png");
console.time("generate");
const { heightfield } = await post("/api/heightfield", {
  texture: { name: "scales", lum: lum(texFile, 24), meanRgb: [70, 140, 85], imageDataUrl: "data:image/png;base64," + fs.readFileSync(texFile).toString("base64") },
  coloredMesh: { vertexCount: 30000, faceCount: 60000, sizeMm: [100, 100, 100], coloredFraction: 1 },
  weights,
});
console.timeEnd("generate");
console.log(heightfield.description);
console.log(gridToDigits(heightfield.grid).join("\n"));
