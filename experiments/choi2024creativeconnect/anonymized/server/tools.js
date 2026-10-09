// Server-side deterministic tools and output validators.
import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs/promises';

/**
 * tool_1 decompose: reference image r1 -> crops r2*.
 * Saves a normalized copy of r1 plus a 2x2 grid of crops and a centre crop.
 */
export async function tool1Decompose(buffer, dir) {
  await fs.mkdir(dir, { recursive: true });
  const ref = sharp(buffer).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).png();
  const refBuf = await ref.toBuffer();
  await fs.writeFile(path.join(dir, 'reference.png'), refBuf);
  const { width, height } = await sharp(refBuf).metadata();
  const hw = Math.floor(width / 2), hh = Math.floor(height / 2);
  const regions = [
    { name: 'top-left', left: 0, top: 0, width: hw, height: hh },
    { name: 'top-right', left: hw, top: 0, width: width - hw, height: hh },
    { name: 'bottom-left', left: 0, top: hh, width: hw, height: height - hh },
    { name: 'bottom-right', left: hw, top: hh, width: width - hw, height: height - hh },
    { name: 'centre', left: Math.floor(width / 4), top: Math.floor(height / 4), width: hw, height: hh },
  ];
  const crops = [];
  for (const [i, r] of regions.entries()) {
    const file = `crop_${i}.png`;
    await sharp(refBuf).extract({ left: r.left, top: r.top, width: r.width, height: r.height }).png().toFile(path.join(dir, file));
    crops.push({ index: i, name: r.name, file, box: { x: r.left / width, y: r.top / height, w: r.width / width, h: r.height / height } });
  }
  return { width, height, file: 'reference.png', crops };
}

/** Validate and sanitize generated SVG (model_5 / model_6 output). */
export function sanitizeSvg(text) {
  const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('output contains no <svg> element');
  let svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("|')\s*(?!#)[^"']*\2/gi, '');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 200000) throw new Error('svg too large');
  return svg;
}
