// model_3 = text-to-image generation model (processes 4–7, 11–16).
// No image API is available, so the provider renders each prompt as a self-contained SVG
// illustration. The output is validated and sanitised before it enters the gallery.
import { callModel } from "./provider.ts";

const MODEL_3 = process.env.MODEL_3 ?? "sonnet";

const SYSTEM_3 =
  "You are a text-to-image model whose output format is SVG. Given a prompt, you render one finished " +
  "editorial illustration as a single standalone SVG document. Interpret the subject visually and imitate " +
  "the requested artistic style as closely as vector graphics allow (palette, texture via filters/patterns, " +
  "line quality, composition). Fill the whole canvas with a composed scene, not an icon. Never include text, " +
  "captions, or letters in the image unless the prompt asks for them. Output only the SVG markup.";

/** Validate and sanitise model-produced SVG markup. Returns null if it is not a usable SVG. */
export function sanitizeSvg(raw: string): string | null {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*)("|')(?!#|data:image\/)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(svg.slice(0, 400))) svg = svg.replace("<svg", '<svg viewBox="0 0 512 512"');
  return svg.length > 200 ? svg : null;
}

/** model_3 generate: one prompt → one image (SVG markup). */
export async function generateImage(promptText: string): Promise<string> {
  const prompt =
    `Prompt: ${promptText}\n\n` +
    'Render it as <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">…</svg>.';
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await callModel({ system: SYSTEM_3, prompt, model: MODEL_3, timeoutMs: 240_000 });
    const svg = sanitizeSvg(text);
    if (svg) return svg;
  }
  throw new Error("model_3 did not return a valid SVG image");
}
