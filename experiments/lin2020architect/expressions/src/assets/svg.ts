// Low-poly sprite helpers. Every sprite is an SVG in viewBox 0 0 100 100, built from flat-shaded facets.
export type Facet = [points: string, fill: string];

export function lowPoly(facets: Facet[]): string {
  const body = facets
    .map(([pts, fill]) => `<polygon points="${pts}" fill="${fill}" stroke="${fill}" stroke-width="0.6" stroke-linejoin="round"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
