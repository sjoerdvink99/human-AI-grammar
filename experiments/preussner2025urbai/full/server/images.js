// Deterministic [tool] image helpers: normalising uploads, cropping, compositing, synthetic scenes.
import sharp from 'sharp';
import { imagePath, newId } from './store.js';
import { drawingToSvg } from './schemas.js';

export const MAX_SIDE = 1024;

export async function saveNormalized(buffer) {
  const id = newId();
  await sharp(buffer).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).png().toFile(imagePath(id));
  return id;
}

export async function saveDataUrl(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw Object.assign(new Error('Expected an image data URL'), { status: 400 });
  return saveNormalized(Buffer.from(m[2], 'base64'));
}

export async function size(id) {
  const { width, height } = await sharp(imagePath(id)).metadata();
  return { width, height };
}

/** Normalised region {x,y,w,h} → pixel box clamped to the image. */
export function toPixels(region, { width, height }) {
  if (!region) return { left: 0, top: 0, width, height };
  const left = Math.round(region.x * width);
  const top = Math.round(region.y * height);
  return {
    left, top,
    width: Math.max(8, Math.min(width - left, Math.round(region.w * width))),
    height: Math.max(8, Math.min(height - top, Math.round(region.h * height))),
  };
}

export async function cropToFile(id, box) {
  const cropId = newId();
  await sharp(imagePath(id)).extract(box).png().toFile(imagePath(cropId));
  return cropId;
}

/** Rasterise a validated drawing into the box and composite it over the base image → new PNG id. */
export async function compositeDrawing(baseId, drawing, box) {
  const svg = drawingToSvg(drawing, box.width, box.height);
  const overlay = await sharp(Buffer.from(svg)).png().toBuffer();
  const id = newId();
  await sharp(imagePath(baseId)).composite([{ input: overlay, left: box.left, top: box.top }]).png().toFile(imagePath(id));
  return id;
}

// ---- synthetic scenes (sample site photo + seeded community ideas) ----
function sceneSvg(extra = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc9ee"/><stop offset="1" stop-color="#dcecf7"/></linearGradient></defs>
  <rect width="960" height="300" fill="url(#sky)"/>
  <rect x="0" y="90" width="210" height="230" fill="#b9a58f"/><rect x="210" y="130" width="180" height="190" fill="#c9b8a0"/>
  <rect x="620" y="70" width="190" height="250" fill="#a89580"/><rect x="810" y="120" width="150" height="200" fill="#bfae98"/>
  ${[0,1,2,3].map((i)=>`<rect x="${25+i*45}" y="120" width="25" height="35" fill="#5c6d7d"/><rect x="${25+i*45}" y="190" width="25" height="35" fill="#5c6d7d"/>`).join('')}
  ${[0,1,2].map((i)=>`<rect x="${645+i*55}" y="100" width="28" height="40" fill="#5c6d7d"/><rect x="${645+i*55}" y="180" width="28" height="40" fill="#5c6d7d"/>`).join('')}
  <rect y="300" width="960" height="340" fill="#9b9b98"/>
  <polygon points="0,640 960,640 960,470 0,500" fill="#6f6f6d"/>
  <rect x="0" y="300" width="960" height="22" fill="#c4c2bc"/>
  <line x1="0" y1="575" x2="960" y2="560" stroke="#eeeeee" stroke-width="6" stroke-dasharray="40 30"/>
  <rect x="420" y="250" width="6" height="80" fill="#444"/><circle cx="423" cy="248" r="8" fill="#ddd"/>
  <rect x="140" y="520" width="120" height="45" rx="10" fill="#c0392b"/><rect x="600" y="505" width="130" height="48" rx="10" fill="#2c3e50"/>
  ${extra}
</svg>`;
}

const tree = (x, y, s = 1) => `<rect x="${x - 6 * s}" y="${y}" width="${12 * s}" height="${60 * s}" fill="#6b4a2b"/><circle cx="${x}" cy="${y - 10 * s}" r="${45 * s}" fill="#3f8f3a"/><circle cx="${x - 25 * s}" cy="${y + 5 * s}" r="${30 * s}" fill="#4ea445"/>`;
const bench = (x, y) => `<rect x="${x}" y="${y}" width="110" height="14" fill="#8a5a33"/><rect x="${x}" y="${y - 22}" width="110" height="10" fill="#8a5a33"/><rect x="${x + 8}" y="${y + 14}" width="8" height="22" fill="#333"/><rect x="${x + 94}" y="${y + 14}" width="8" height="22" fill="#333"/>`;
const planter = (x, y) => `<rect x="${x}" y="${y}" width="140" height="40" fill="#7f6a55"/><ellipse cx="${x + 70}" cy="${y}" rx="72" ry="22" fill="#5aa64c"/><circle cx="${x + 40}" cy="${y - 8}" r="6" fill="#e84a5f"/><circle cx="${x + 95}" cy="${y - 6}" r="6" fill="#f6c90e"/>`;
const shadeSail = (x, y) => `<polygon points="${x},${y} ${x + 260},${y - 30} ${x + 230},${y + 40}" fill="#f2efe6" opacity="0.92"/><line x1="${x}" y1="${y}" x2="${x}" y2="${y + 170}" stroke="#555" stroke-width="5"/><line x1="${x + 260}" y1="${y - 30}" x2="${x + 260}" y2="${y + 160}" stroke="#555" stroke-width="5"/>`;
const swing = (x, y) => `<line x1="${x}" y1="${y}" x2="${x + 40}" y2="${y - 120}" stroke="#2d6cdf" stroke-width="8"/><line x1="${x + 160}" y1="${y}" x2="${x + 120}" y2="${y - 120}" stroke="#2d6cdf" stroke-width="8"/><line x1="${x + 40}" y1="${y - 120}" x2="${x + 120}" y2="${y - 120}" stroke="#2d6cdf" stroke-width="8"/><line x1="${x + 80}" y1="${y - 120}" x2="${x + 80}" y2="${y - 40}" stroke="#333" stroke-width="3"/><rect x="${x + 62}" y="${y - 40}" width="36" height="8" fill="#e67e22"/>`;
const lamp = (x, y) => `<rect x="${x}" y="${y}" width="6" height="140" fill="#333"/><circle cx="${x + 3}" cy="${y}" r="14" fill="#fff3b0"/><circle cx="${x + 3}" cy="${y}" r="30" fill="#fff3b0" opacity="0.3"/>`;
const bikeLane = () => `<polygon points="0,500 960,470 960,440 0,470" fill="#3fa06a"/>`;
const pond = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="120" ry="30" fill="#5fa8d3"/><ellipse cx="${x}" cy="${y}" rx="125" ry="34" fill="none" stroke="#7a7a6a" stroke-width="6"/>`;

export const SAMPLE_SCENE = () => sceneSvg();
export const SEED_IDEAS = [
  { title: 'Benches under trees', description: 'Two benches with new trees so older neighbours can rest in the shade.', author: 'Amira', svg: sceneSvg(tree(300, 360) + tree(700, 350) + bench(360, 420) + bench(520, 430)) },
  { title: 'Green planters instead of parking', description: 'Replace two parking spots with flowering planters that store rainwater.', author: 'Jonas', svg: sceneSvg(planter(120, 520) + planter(600, 500)) },
  { title: 'Shade sail for hot summers', description: 'A light shade sail over the square to cool it down in summer.', author: 'Lea', svg: sceneSvg(shadeSail(330, 300)) },
  { title: 'Small play corner', description: 'A swing and soft ground so kids can play safely on the way to school.', author: 'Tom', svg: sceneSvg(swing(380, 470)) },
  { title: 'Better lighting at night', description: 'Warm street lamps so the square feels safe in the evening.', author: 'Sofia', svg: sceneSvg(lamp(250, 330) + lamp(560, 320) + lamp(820, 330)) },
  { title: 'Protected bike lane', description: 'A green, protected bike lane to make cycling to school safer.', author: 'Mehmet', svg: sceneSvg(bikeLane()) },
  { title: 'Rain garden with water feature', description: 'A small rain garden pond that collects stormwater and attracts birds.', author: 'Nora', svg: sceneSvg(pond(480, 420) + tree(240, 360, 0.8)) },
  { title: 'Picnic benches & trees', description: 'Long tables to have lunch together, framed by new trees.', author: 'Ravi', svg: sceneSvg(tree(220, 360) + bench(420, 430) + bench(560, 430) + tree(780, 360)) },
];

export async function renderSvgToImage(svg) {
  return saveNormalized(await sharp(Buffer.from(svg)).png().toBuffer());
}
