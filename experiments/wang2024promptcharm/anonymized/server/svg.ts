// Validation and sanitisation of generated SVG (r3 / r24 / r35 / r3_2).
// The browser only ever renders these through <img src="data:...">, which never runs scripts,
// but we still strip active content so a stored SVG is inert anywhere it is opened.

export const SVG_SIZE = 512;

export function sanitizeSvg(raw: string): string {
  let svg = raw.trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('reply contains no <svg> element');
  svg = svg.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // Fixed pixel size so canvases rasterise the same way everywhere.
  svg = svg.replace(/<svg([^>]*)>/, (_m, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '');
    const withViewBox = /viewBox/.test(cleaned) ? cleaned : `${cleaned} viewBox="0 0 ${SVG_SIZE} ${SVG_SIZE}"`;
    return `<svg${withViewBox} width="${SVG_SIZE}" height="${SVG_SIZE}">`;
  });
  return svg;
}

/** Returns a problem description, or null when the SVG is acceptable. */
export function checkSvg(svg: string, keywordCount: number): string | null {
  if (svg.length > 120_000) return 'SVG is too large (keep it under 100 KB)';
  if (!/data-k\s*=/.test(svg)) return 'no element carries a data-k attribute naming the keywords it depicts';
  const tagged = new Set<number>();
  for (const m of svg.matchAll(/data-k\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    for (const part of (m[1] ?? m[2]).split(/[ ,]+/).filter(Boolean)) {
      const n = Number(part);
      if (Number.isInteger(n)) {
        if (n < 0 || n >= keywordCount) return `data-k index ${n} is out of range 0..${keywordCount - 1}`;
        tagged.add(n);
      }
    }
  }
  if (!tagged.has(0)) return 'the subject keyword (index 0) is not tagged on any element';
  return null;
}
