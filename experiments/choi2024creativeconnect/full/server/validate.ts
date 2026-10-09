import sharp from 'sharp';
// Validation of generative outputs.

/** Normalize keyword lists: trim, lowercase, strip punctuation, dedupe, max 4 words. */
export function cleanKeywords(raw: unknown, exclude: string[] = []): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(exclude.map((k) => k.toLowerCase().trim()));
  const out: string[] = [];
  for (const k of raw) {
    if (typeof k !== 'string') continue;
    const kw = k
      .toLowerCase()
      .replace(/^[\s\-•*\d.]+/, '')
      .replace(/["'.;:!?]+$/g, '')
      .trim();
    if (!kw || kw.split(/\s+/).length > 4 || kw.length > 40 || seen.has(kw)) continue;
    seen.add(kw);
    out.push(kw);
  }
  return out;
}

/**
 * Validate and sanitize a generated SVG. Removes scripts, event handlers, foreign objects and
 * external references, and ensures a viewBox. Throws if the output is not an SVG.
 */
export function sanitizeSvg(raw: unknown, width: number, height: number): string {
  if (typeof raw !== 'string') throw new Error('svg missing');
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> element');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<image\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/i.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, `<svg viewBox="0 0 ${width} ${height}"`);
  svg = balanceTags(svg);
  if (svg.length < 80) throw new Error('svg too small');
  return svg;
}

/** Repair common generation slips: drop stray closing tags and close unclosed elements. */
export function balanceTags(xml: string): string {
  const stack: string[] = [];
  let out = '';
  let last = 0;
  const re = /<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [tag, closing, name, selfClosing] = m;
    out += xml.slice(last, m.index);
    last = m.index + tag.length;
    if (selfClosing) out += dedupeAttributes(tag);
    else if (!closing) {
      stack.push(name);
      out += dedupeAttributes(tag);
    } else if (stack.includes(name)) {
      while (stack.length) {
        const top = stack.pop()!;
        out += `</${top}>`;
        if (top === name) break;
      }
    } // else: stray closing tag, dropped
  }
  out += xml.slice(last);
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

/** Sanitize and check that the SVG is well-formed and renderable (librsvg via sharp). */
export async function validateSvg(raw: unknown, width: number, height: number): Promise<string> {
  const svg = sanitizeSvg(raw, width, height);
  try {
    await sharp(Buffer.from(svg)).resize(32).png().toBuffer();
  } catch (e) {
    throw new Error(`invalid svg: ${(e as Error).message.slice(0, 120)}`);
  }
  return svg;
}

/** Keep only the first occurrence of each attribute in a start tag. */
function dedupeAttributes(tag: string): string {
  const seen = new Set<string>();
  return tag.replace(/\s([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (all, name: string) => {
    if (seen.has(name)) return '';
    seen.add(name);
    return all;
  });
}
