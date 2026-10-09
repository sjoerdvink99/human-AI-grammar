import type { Layout } from './types.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * tool_1 translate: r2 (layout, spatial) -> r3 (layout preview, visual).
 * Deterministic SVG rendering of the boxes and their labels.
 */
export function renderLayout(layout: Layout): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}">`,
  );
  parts.push(`<rect width="100%" height="100%" fill="#f7f7f2"/>`);
  for (const o of layout.objects) {
    parts.push(
      `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${esc(o.color)}" fill-opacity="0.55" stroke="${esc(o.color)}" stroke-width="2" rx="4"/>`,
    );
    const fs = Math.max(10, Math.min(18, o.h / 4));
    parts.push(
      `<text x="${o.x + o.w / 2}" y="${o.y + o.h / 2}" font-family="sans-serif" font-size="${fs}" text-anchor="middle" dominant-baseline="middle" fill="#222">${esc(o.label)}</text>`,
    );
  }
  parts.push('</svg>');
  return parts.join('');
}
