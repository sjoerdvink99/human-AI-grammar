// Validation of model_3 output: an images_1 item must be a safe, self-contained SVG.
export const MAX_SVG_BYTES = 80_000;

export function sanitizeSvg(raw: string): string {
  let svg = String(raw ?? '').trim();
  const fenced = svg.match(/```(?:svg|xml)?\s*([\s\S]*?)```/);
  if (fenced) svg = fenced[1].trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('output is not an <svg> document');
  svg = svg.slice(start, end + 6);
  if (svg.length > MAX_SVG_BYTES) throw new Error('svg too large');
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(svg.slice(0, 400))) throw new Error('svg needs a viewBox');
  return svg;
}
