// Deterministic renderer: scene layout (r3) + selected elements (r2*) -> SVG string.
export const SCENE_W = 800;
export const SCENE_H = 500;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderSceneSvg(scene, elements) {
  const byId = Object.fromEntries(elements.map((e) => [e.id, e]));
  const bg = scene.background;
  const horizonY = Math.round(bg.horizon * SCENE_H);
  const items = [...scene.elements].sort((a, b) => a.z - b.z).map((p) => {
    const el = byId[p.id];
    if (!el) return '';
    const size = p.scale * SCENE_H; // element box edge in px
    const x = p.x * SCENE_W - size / 2;
    const y = p.y * SCENE_H - size; // y is where the element's base sits
    const flip = p.flip ? `translate(${size} 0) scale(-1 1)` : '';
    const inner = el.kind === 'upload'
      ? `<image href="${esc(el.dataUrl)}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMax meet"/>`
      : el.svg;
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) ${flip}"><svg width="${size.toFixed(1)}" height="${size.toFixed(1)}" viewBox="0 0 100 100" overflow="visible">${inner}</svg></g>`;
  }).join('');
  const caption = scene.caption
    ? `<rect x="0" y="${SCENE_H - 44}" width="${SCENE_W}" height="44" fill="rgba(0,0,0,0.45)"/><text x="${SCENE_W / 2}" y="${SCENE_H - 16}" text-anchor="middle" font-family="Georgia, serif" font-size="20" fill="#fff">${esc(scene.caption)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SCENE_W} ${SCENE_H}" width="${SCENE_W}" height="${SCENE_H}"><rect width="${SCENE_W}" height="${horizonY}" fill="${bg.sky}"/><rect y="${horizonY}" width="${SCENE_W}" height="${SCENE_H - horizonY}" fill="${bg.ground}"/>${items}${caption}</svg>`;
}
