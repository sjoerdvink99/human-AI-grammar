// Validation + sanitizing of generated SVG illustrations, and SVG → PNG for PowerPoint.
import { Resvg } from "@resvg/resvg-js";

export function sanitizeSvg(input: string): string {
  const m = input.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("output is not an SVG document");
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<text[\s\S]*?<\/text>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 400 300"');
  svgToPng(svg); // throws if the SVG cannot be rendered
  return svg;
}

export function svgToPng(svg: string, width = 800): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "white" }).render().asPng();
}
