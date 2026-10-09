// Validation of model_5 output (skybox_hdr): must be a single 2:1 equirectangular SVG.
// The SVG is only ever rendered as an image (no script execution), but we still strip
// active content and external references, and normalise its size.

export const SKYBOX_W = 2048;
export const SKYBOX_H = 1024;

export function sanitizeSkyboxSvg(raw: string): string {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("skybox_hdr: output is not an SVG document");
  let svg = raw.slice(start, end + 6);

  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<(image|use|a|iframe|object|embed)\b[^>]*?\/>/gi, (m, tag) =>
      tag === "use" && /href="#/.test(m) ? m : "")
    .replace(/\s(?:xlink:)?href\s*=\s*"(?!#)[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, "none");

  // Normalise root element: xmlns, explicit 2:1 size, viewBox.
  svg = svg.replace(/<svg\b[^>]*>/i, (root) => {
    const vb = root.match(/viewBox\s*=\s*"([^"]+)"/i)?.[1] ?? `0 0 ${SKYBOX_W} ${SKYBOX_H}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SKYBOX_W}" height="${SKYBOX_H}" viewBox="${vb}" preserveAspectRatio="none">`;
  });

  const shapes = (svg.match(/<(rect|path|circle|ellipse|polygon|polyline|line)\b/gi) || []).length;
  if (shapes < 5) throw new Error("skybox_hdr: SVG has too little content");
  return svg;
}
