// Validation of generative image output from model_1: extract one <svg> element, strip anything
// active or external, and make sure it has a usable viewBox.

export class InvalidSvgError extends Error {}

export function extractSvg(text: string): string {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new InvalidSvgError('model output contained no <svg> element');
  let svg = text.slice(start, end + '</svg>'.length);

  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    // only internal (#id) or data: references are allowed
    .replace(/\s(xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '');

  const openTag = /<svg[^>]*>/i.exec(svg)![0];
  let newOpen = openTag;
  if (!/xmlns\s*=/.test(newOpen)) newOpen = newOpen.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox\s*=/.test(newOpen)) newOpen = newOpen.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  // size is controlled by the canvas item, not the SVG
  newOpen = newOpen.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  newOpen = newOpen.replace(/<svg/i, '<svg width="512" height="512"');
  svg = svg.replace(openTag, newOpen);

  if (svg.length < 80) throw new InvalidSvgError('svg is too small to be a sketch');
  if (svg.length > 400_000) throw new InvalidSvgError('svg is too large');
  const drawn = (svg.match(/<(path|line|polyline|polygon|circle|ellipse|rect|text)\b/gi) ?? []).length;
  if (drawn < 2) throw new InvalidSvgError('svg contains almost no drawing elements');
  return svg;
}
