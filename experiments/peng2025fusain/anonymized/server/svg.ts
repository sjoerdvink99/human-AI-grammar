/**
 * Validation for generative visual output (r16). The model returns SVG text;
 * we extract the <svg> element, strip anything executable or external,
 * and normalise the viewport so it can be rasterised safely in the browser.
 */

export const MAX_SVG_BYTES = 400_000;

export class SvgValidationError extends Error {}

export function extractSvg(text: string): string {
  const fenced = /```(?:svg|xml)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced && /<svg[\s>]/i.test(fenced[1]) ? fenced[1] : text;
  const start = body.search(/<svg[\s>]/i);
  const end = body.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) throw new SvgValidationError("Model output contained no <svg> element");
  return body.slice(start, end + "</svg>".length);
}

export function sanitizeSvg(svg: string, viewBox: { w: number; h: number }): string {
  if (svg.length > MAX_SVG_BYTES) throw new SvgValidationError("SVG too large");
  let s = svg;
  s = s.replace(/<\?xml[\s\S]*?\?>/gi, "");
  s = s.replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[^>]*\/?>/gi, "");
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // only internal references allowed (gradients, clip paths, symbols)
  s = s.replace(/\s(xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _a, _q, d1, d2) => {
    const v = (d1 ?? d2 ?? "").trim();
    return v.startsWith("#") ? m : "";
  });
  s = s.replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, "none");
  s = s.replace(/@import[^;]*;/gi, "");

  // normalise the root element
  s = s.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const keep = attrs
      .replace(/\s(width|height|viewBox|xmlns(:xlink)?|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, "")
      .trim();
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${viewBox.w}" height="${viewBox.h}" viewBox="0 0 ${viewBox.w} ${viewBox.h}" preserveAspectRatio="none"${keep ? " " + keep : ""}>`;
  });

  const shapes = s.match(/<(path|rect|circle|ellipse|polygon|polyline|line|text|use|g)\b/gi) ?? [];
  if (shapes.length < 1) throw new SvgValidationError("SVG has no drawable content");
  return s;
}

/** Extract the inner markup of an <svg> so it can be nested inside another. */
export function innerSvg(svg: string): string {
  const open = /<svg\b[^>]*>/i.exec(svg);
  if (!open) return svg;
  const end = svg.toLowerCase().lastIndexOf("</svg>");
  return svg.slice(open.index + open[0].length, end);
}
