// Validation of generative / model outputs before they are returned to the client.

/** Extract a single SVG document from model text and remove anything unsafe. Throws if none is found. */
export function extractSvg(text: string): string {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('model output contained no complete <svg> document');
  let svg = text.slice(start, end + 6);
  svg = sanitizeSvg(svg);
  if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '$1"#"');
}

/** Extract the first JSON object from model text. */
export function extractJson(text: string): any {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model output contained no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

export interface SegmentOut { box: number; label: string; elements: number[] }

export function validateSegments(obj: any, boxCount: number, elementCount: number): SegmentOut[] {
  if (!obj || !Array.isArray(obj.segments)) throw new Error('segments: missing "segments" array');
  const out: SegmentOut[] = [];
  for (const s of obj.segments) {
    const box = Number(s?.box);
    if (!Number.isInteger(box) || box < 0 || box >= boxCount) continue;
    const elements = Array.isArray(s.elements)
      ? [...new Set(s.elements.map(Number).filter((k: number) => Number.isInteger(k) && k >= 0 && k < elementCount))] as number[]
      : [];
    if (!elements.length) continue;
    out.push({ box, label: String(s.label || 'object').slice(0, 40), elements });
  }
  return out;
}

export function validateDepths(obj: any, elementCount: number): number[] {
  if (!obj || !Array.isArray(obj.depths)) throw new Error('depth: missing "depths" array');
  const depths = new Array(elementCount).fill(0.5);
  for (const d of obj.depths) {
    const k = Number(d?.k);
    const v = Number(d?.depth);
    if (Number.isInteger(k) && k >= 0 && k < elementCount && Number.isFinite(v)) depths[k] = Math.min(1, Math.max(0, v));
  }
  return depths;
}
