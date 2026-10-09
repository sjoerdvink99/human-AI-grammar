// Validation of generative visual outputs (~): the model must return well-formed, safe SVG.
import { XMLValidator } from 'fast-xml-parser';

export class OutputError extends Error {}

function sanitize(markup: string): string {
  return markup
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    // only internal references or inline data images
    .replace(/(\s(?:xlink:)?href\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, pre, _q, a, b) => {
      const v = (a ?? b ?? '').trim();
      return v.startsWith('#') || v.startsWith('data:image/') ? m : '';
    })
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
}

function stripFences(text: string): string {
  return text.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '');
}

/** Extract a complete <svg> document of the given size from model text. */
export function extractSvg(text: string, width: number, height: number): string {
  const t = stripFences(text);
  const start = t.search(/<svg[\s>]/i);
  const end = t.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new OutputError('model output contained no <svg> element');
  let svg = sanitize(t.slice(start, end + 6));
  // normalise root attributes so every image has the canvas size the app expects
  svg = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const keep = attrs
      .replace(/\s(width|height|viewBox|xmlns|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .replace(/\sxmlns:xlink\s*=\s*("[^"]*"|'[^']*')/gi, '');
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"${keep}>`;
  });
  const valid = XMLValidator.validate(svg);
  if (valid !== true) throw new OutputError(`model SVG is not well-formed: ${valid.err.msg}`);
  return svg;
}

/** Extract an SVG fragment (elements only, no root) from model text. */
export function extractFragment(text: string): string {
  const t = stripFences(text);
  let frag: string;
  const s = t.search(/<svg[\s>]/i);
  const e = t.toLowerCase().lastIndexOf('</svg>');
  if (s >= 0 && e > s) {
    const inner = t.slice(s, e);
    frag = inner.slice(inner.indexOf('>') + 1);
  } else {
    const first = t.indexOf('<');
    const last = t.lastIndexOf('>');
    if (first < 0 || last < first) throw new OutputError('model output contained no SVG elements');
    frag = t.slice(first, last + 1);
  }
  frag = sanitize(frag);
  const valid = XMLValidator.validate(`<g>${frag}</g>`);
  if (valid !== true) throw new OutputError(`model SVG fragment is not well-formed: ${valid.err.msg}`);
  return frag;
}
