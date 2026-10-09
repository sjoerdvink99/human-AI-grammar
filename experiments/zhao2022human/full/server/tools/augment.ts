// tool_3 expand: shape and colour augmentations of the labeled patches.
import fs from "node:fs";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { AUG_DIR } from "../paths.ts";

export const AUGMENTATIONS: { name: string; apply: (s: Sharp, size: number) => Sharp }[] = [
  { name: "original", apply: (s) => s },
  { name: "flip_h", apply: (s) => s.flop() },
  { name: "rot90", apply: (s) => s.rotate(90) },
  { name: "zoom", apply: (s, size) => s.resize(Math.round(size * 1.4)).extract({ left: Math.round(size * 0.2), top: Math.round(size * 0.2), width: size, height: size }) },
  { name: "hue", apply: (s) => s.modulate({ hue: 25 }) },
  { name: "bright", apply: (s) => s.modulate({ brightness: 1.25 }) },
];

/** Returns absolute paths of the augmented copies (the original is included first). */
export async function augmentPatch(srcAbs: string, key: string): Promise<string[]> {
  fs.mkdirSync(AUG_DIR, { recursive: true });
  const meta = await sharp(srcAbs).metadata();
  const size = Math.min(meta.width!, meta.height!);
  const outs: string[] = [];
  for (const aug of AUGMENTATIONS) {
    const out = path.join(AUG_DIR, `${key}_${aug.name}.png`);
    if (!fs.existsSync(out)) {
      const buf = await aug.apply(sharp(srcAbs).resize(size, size), size).png().toBuffer();
      await sharp(buf).resize(size, size).png().toFile(out);
    }
    outs.push(out);
  }
  return outs;
}
