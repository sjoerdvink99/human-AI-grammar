/**
 * Validation of generative visual output: the model must return a single well-formed-looking
 * SVG document. Strips anything executable and normalises the root size.
 */
export function extractSvg(raw: string, width: number, height: number): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Model output did not contain an <svg> element');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#')
    .replace(/<(image|use)\b[^>]*\bhref\s*=\s*["'](?!#)[^"']*["'][^>]*\/?>/gi, '');
  // ensure namespace and viewBox
  const open = svg.match(/<svg\b[^>]*>/i)![0];
  let newOpen = open;
  if (!/xmlns=/.test(newOpen)) newOpen = newOpen.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(newOpen)) newOpen = newOpen.replace('<svg', `<svg viewBox="0 0 ${width} ${height}"`);
  newOpen = newOpen.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  newOpen = newOpen.replace('<svg', `<svg width="${width}" height="${height}"`);
  svg = svg.replace(open, newOpen);
  if (svg.length < 80) throw new Error('SVG output was empty');
  return svg;
}

export function viewBoxOf(svg: string): { width: number; height: number } {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb) return { width: Number(vb[1]), height: Number(vb[2]) };
  return { width: 640, height: 480 };
}
