// Validation of generative visual output (model_4): extract one <svg> element and strip anything active.
export function sanitizeSvg(raw) {
  const s = String(raw ?? '');
  const m = s.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('No <svg> element in model output');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    // only allow internal references (#id) or data: images in href
    .replace(/\s(xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
  if (!/^<svg[^>]*xmlns=/i.test(svg)) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/^<svg[^>]*viewBox=/i.test(svg)) svg = svg.replace(/^<svg/i, '<svg viewBox="0 0 512 512"');
  if (svg.length > 200_000) throw new Error('SVG too large');
  return svg;
}
