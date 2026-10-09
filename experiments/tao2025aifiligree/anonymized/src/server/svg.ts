// Validation of generative visual outputs (the `~` steps): the model's SVG must parse,
// be self-contained and safe, and match the requested canvas size.
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const FORBIDDEN_TAGS = /<\s*(script|foreignObject|iframe|object|embed|image|use|style)\b/i;
const FORBIDDEN_ATTRS = /\s(on[a-z]+)\s*=/i;
const EXTERNAL_REF = /(href\s*=\s*["'](?!#))|url\(\s*["']?(?!#)/i;

export function extractSvg(text: string): string {
  const start = text.indexOf('<svg');
  const end = text.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('no complete <svg>…</svg> element found');
  return text.slice(start, end + 6);
}

export interface CheckedSvg {
  svg: string;
  width: number;
  height: number;
}

/** Validates and normalises an SVG so its viewBox is exactly 0 0 width height. */
export function checkSvg(raw: string, width: number, height: number): CheckedSvg {
  let svg = extractSvg(raw.trim());
  const valid = XMLValidator.validate(svg);
  if (valid !== true) throw new Error(`SVG is not well-formed: ${valid.err.msg} (line ${valid.err.line})`);
  if (FORBIDDEN_TAGS.test(svg)) throw new Error('SVG contains a forbidden element (script/style/image/use/foreignObject)');
  if (FORBIDDEN_ATTRS.test(svg)) throw new Error('SVG contains an event-handler attribute');
  if (EXTERNAL_REF.test(svg)) throw new Error('SVG references an external resource');

  const parsed = new XMLParser({ ignoreAttributes: false }).parse(svg);
  if (!parsed.svg) throw new Error('root element is not <svg>');

  // Normalise root attributes.
  svg = svg.replace(/<svg\b[^>]*>/, (open) => {
    let o = open
      .replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*"[^"]*"/g, '')
      .replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*'[^']*'/g, '');
    if (!/xmlns\s*=/.test(o)) o = o.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    return o.replace(/\s*\/?>$/, '') + ` width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  });
  if (svg.length > 400_000) throw new Error('SVG is too large');
  return { svg, width, height };
}

export function viewBoxSize(svg: string): { width: number; height: number } | null {
  const m = svg.match(/viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (m) return { width: Number(m[3]), height: Number(m[4]) };
  const w = svg.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/);
  const h = svg.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/);
  if (w && h) return { width: Number(w[1]), height: Number(h[1]) };
  return null;
}
