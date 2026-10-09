// Deterministic SVG helpers used by validation of model output and by tool_3 compose.

/** Validate and sanitise model-generated SVG: one <svg> root, no scripts, events or external refs. */
export function sanitizeSvg(input: string): string {
  const start = input.search(/<svg[\s>]/i);
  const end = input.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('Model output does not contain an <svg> element');
  let svg = input.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<image[^>]*\/?>(?:<\/image>)?/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  // Ensure namespace and viewBox so it renders as a standalone image.
  svg = svg.replace(/<svg([^>]*)>/i, (_m, attrs: string) => {
    let a = attrs;
    if (!/xmlns=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/viewBox=/i.test(a)) a += ' viewBox="0 0 400 300"';
    return `<svg${a}>`;
  });
  return svg;
}

/** Prefix ids so several illustrations can be nested into one composition without clashes. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\sid\s*=\s*"([^"]+)"/g, (_m, id) => ` id="${prefix}${id}"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (_m, id) => `url(#${prefix}${id})`)
    .replace(/((?:xlink:)?href)\s*=\s*"#([^"]+)"/g, (_m, attr, id) => `${attr}="#${prefix}${id}"`);
}

/** Turn a standalone <svg> into a nested one placed at x,y with the given size. */
export function placeSvg(svg: string, x: number, y: number, w: number, h: number, prefix: string): string {
  const inner = prefixIds(svg, prefix);
  return inner.replace(/<svg([^>]*)>/i, (_m, attrs: string) => {
    const cleaned = attrs.replace(/\s(?:x|y|width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/g, '');
    return `<svg${cleaned} x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice">`;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Greedy word wrap by approximate character width. */
export function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/\s*\S*$/, '') + '…';
    return kept;
  }
  return lines;
}
