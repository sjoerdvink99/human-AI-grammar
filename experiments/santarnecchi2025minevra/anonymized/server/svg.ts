// Validation and sanitisation of generated SVG (the ~ output of model_1).

export interface SvgCheck {
  ok: boolean;
  svg: string;
  problems: string[];
}

export function sanitizeSvg(raw: string): SvgCheck {
  const problems: string[] = [];
  let svg = raw.trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < 0) return { ok: false, svg: '', problems: ['not an <svg> document'] };
  svg = svg.slice(start, end + 6);
  if (svg.length > 60_000) return { ok: false, svg: '', problems: ['SVG too large'] };

  // Strip anything executable or external.
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');

  if (!/viewBox\s*=/.test(svg)) {
    problems.push('missing viewBox; assumed 0 0 512 512');
    svg = svg.replace('<svg', '<svg viewBox="0 0 512 512"');
  }
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/id\s*=\s*["']object["']/.test(svg)) problems.push('no #object group');
  if (!/id\s*=\s*["']background["']/.test(svg)) problems.push('no #background group');
  return { ok: /id\s*=\s*["']object["']/.test(svg), svg, problems };
}
