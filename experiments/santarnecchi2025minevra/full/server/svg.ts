// SVG utilities: sanitisation of model output and the background-removal primitive used by tool_2.

export function sanitizeSvg(raw: string): string {
  const start = raw.indexOf('<svg');
  const end = raw.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('output is not an SVG');
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(svg.slice(0, 200))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 200_000) throw new Error('SVG too large');
  return svg;
}

/** Index range [start, end) of the element opened at `openIdx` (tag name `tag`), balancing nesting. */
function elementRange(svg: string, openIdx: number, tag: string): [number, number] | null {
  const openTagEnd = svg.indexOf('>', openIdx);
  if (openTagEnd < 0) return null;
  if (svg[openTagEnd - 1] === '/') return [openIdx, openTagEnd + 1];
  const re = new RegExp(`<${tag}[\\s>/]|</${tag}\\s*>`, 'g');
  re.lastIndex = openTagEnd + 1;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    if (m[0].startsWith('</')) depth--;
    else {
      const tEnd = svg.indexOf('>', m.index);
      if (svg[tEnd - 1] !== '/') depth++;
    }
    if (depth === 0) return [openIdx, m.index + m[0].length];
  }
  return null;
}

function viewBoxSize(svg: string): [number, number] {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (vb) return [parseFloat(vb[1]), parseFloat(vb[2])];
  return [512, 512];
}

/** Removes the background layer; returns the SVG with only the object on a transparent canvas. */
export function removeBackground(svg: string): { svg: string; removed: number } {
  let out = svg;
  let removed = 0;
  // 1. Explicit background layer(s).
  for (;;) {
    const m = out.match(/<g\b[^>]*\bid\s*=\s*["']background["'][^>]*>/i);
    if (!m || m.index === undefined) break;
    const r = elementRange(out, m.index, 'g');
    if (!r) break;
    out = out.slice(0, r[0]) + out.slice(r[1]);
    removed++;
  }
  // 2. Any rect that covers (almost) the full canvas, outside the object layer.
  const [w, h] = viewBoxSize(out);
  const objStart = out.search(/<g\b[^>]*\bid\s*=\s*["']object["']/i);
  out = out.replace(/<rect\b[^>]*\/?>(?:\s*<\/rect>)?/gi, (tag, offset: number) => {
    if (objStart >= 0 && offset > objStart) return tag;
    const num = (a: string) => {
      const mm = tag.match(new RegExp(`\\b${a}\\s*=\\s*["']([-\\d.]+)(%?)["']`));
      if (!mm) return a === 'x' || a === 'y' ? 0 : NaN;
      const v = parseFloat(mm[1]);
      return mm[2] === '%' ? (v / 100) * (a === 'width' || a === 'x' ? w : h) : v;
    };
    const covers = num('width') >= w * 0.95 && num('height') >= h * 0.95 && num('x') <= w * 0.05 && num('y') <= h * 0.05;
    if (covers) { removed++; return ''; }
    return tag;
  });
  return { svg: out, removed };
}
