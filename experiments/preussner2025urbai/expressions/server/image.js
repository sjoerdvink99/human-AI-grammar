// Deterministic image tooling: normalising uploads, compositing model SVG overlays, the demo site photo.
import sharp from 'sharp';

export const MAX_WIDTH = 1024;

export async function normalizeImage(buffer) {
  const img = sharp(buffer).rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true }).png();
  const out = await img.toBuffer();
  const meta = await sharp(out).metadata();
  return { buffer: out, width: meta.width, height: meta.height };
}

// Wrap the model's SVG so it is sized to the image and clipped to the edit region.
export function wrapOverlay(svg, width, height, region) {
  const inner = svg.replace(/<\?xml[^>]*>/, '').replace(/<svg\b([^>]*)>/, (m, attrs) => {
    const cleaned = attrs.replace(/\s(width|height|x|y)\s*=\s*("[^"]*"|'[^']*')/g, '');
    return `<svg${cleaned} x="0" y="0" width="${width}" height="${height}">`;
  });
  const r = {
    x: region.x * width, y: region.y * height, w: region.w * width, h: region.h * height,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><clipPath id="__edit_region"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/></clipPath></defs>
<g clip-path="url(#__edit_region)">${inner}</g></svg>`;
}

export async function renderOverlay(svg, width, height, region) {
  const wrapped = wrapOverlay(svg, width, height, region);
  return sharp(Buffer.from(wrapped)).resize(width, height).png().toBuffer();
}

// Tool part of [model modify]~: base image + overlay -> proposal PNG
export async function composite(baseBuffer, svg, region) {
  const meta = await sharp(baseBuffer).metadata();
  const overlay = await renderOverlay(svg, meta.width, meta.height, region);
  return sharp(baseBuffer).composite([{ input: overlay }]).png().toBuffer();
}

// A drawn stand-in "photo" of a car-dominated street corner, so the demo works offline.
export function demoSiteSvg() {
  const W = 1024; const H = 640;
  const windows = (x0, y0, cols, rows, w, h, gx, gy, fill) => {
    let s = '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      s += `<rect x="${x0 + c * (w + gx)}" y="${y0 + r * (h + gy)}" width="${w}" height="${h}" fill="${fill}" opacity="0.9"/>`;
    }
    return s;
  };
  let cars = '';
  const carColors = ['#8a1c1c', '#2d4a6b', '#c9c9c9', '#333', '#5d6d3a', '#b58b2b'];
  for (let i = 0; i < 6; i++) {
    const x = 360 + i * 105; const y = 470;
    cars += `<g><rect x="${x}" y="${y}" width="90" height="38" rx="9" fill="${carColors[i]}"/>
      <rect x="${x + 14}" y="${y - 18}" width="58" height="24" rx="7" fill="${carColors[i]}"/>
      <rect x="${x + 20}" y="${y - 14}" width="46" height="15" rx="4" fill="#9fb7c9"/>
      <circle cx="${x + 20}" cy="${y + 38}" r="10" fill="#111"/><circle cx="${x + 70}" cy="${y + 38}" r="10" fill="#111"/></g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ec5e8"/><stop offset="1" stop-color="#dfe9f1"/></linearGradient>
  <linearGradient id="asphalt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b5e63"/><stop offset="1" stop-color="#3b3d41"/></linearGradient>
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="n"/><feColorMatrix type="saturate" values="0"/><feBlend in="SourceGraphic" in2="n" mode="multiply"/></filter>
</defs>
<g filter="url(#grain)">
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<rect x="0" y="90" width="230" height="330" fill="#b9a48c"/>${windows(20, 115, 4, 6, 34, 30, 18, 20, '#4b5d6e')}
<rect x="230" y="150" width="260" height="270" fill="#c8c1b5"/>${windows(250, 170, 5, 5, 34, 28, 16, 20, '#53677a')}
<rect x="490" y="60" width="220" height="360" fill="#8f7f74"/>${windows(510, 80, 4, 7, 34, 30, 16, 16, '#3f5162')}
<rect x="710" y="130" width="314" height="290" fill="#d6cdbd"/>${windows(730, 150, 6, 5, 34, 28, 16, 22, '#4e6273')}
<rect x="0" y="380" width="${W}" height="42" fill="#7d7a74"/>
<rect x="0" y="420" width="${W}" height="40" fill="#a9a59d"/>
<rect x="0" y="460" width="${W}" height="${H - 460}" fill="url(#asphalt)"/>
${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${330 + i * 105}" y="460" width="4" height="70" fill="#e8e8e8"/>`).join('')}
${cars}
${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${40 + i * 48}" y="575" width="30" height="65" fill="#eeeeee" transform="skewX(-12)"/>`).join('')}
<rect x="60" y="445" width="160" height="15" fill="#8d8a84"/>
<rect x="295" y="330" width="8" height="130" fill="#444"/><rect x="285" y="322" width="40" height="10" fill="#444"/>
<rect x="20" y="560" width="250" height="6" fill="#ddd"/>
</g>
</svg>`;
}

export async function demoSitePhoto() {
  return sharp(Buffer.from(demoSiteSvg())).png().toBuffer();
}
