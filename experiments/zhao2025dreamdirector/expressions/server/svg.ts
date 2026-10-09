/** [tool] Deterministic validation/sanitization of model_2 SVG output. */

export function sanitizeSvg(input: string): string | null {
  const start = input.indexOf('<svg');
  const end = input.lastIndexOf('</svg>');
  if (start < 0 || end < start) return null;
  let svg = input.slice(start, end + '</svg>'.length);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/viewBox=/i.test(svg)) svg = svg.replace('<svg', '<svg viewBox="0 0 512 512"');
  if (!/xmlns=/i.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
