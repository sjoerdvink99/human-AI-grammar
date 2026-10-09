// model_8 translate — vision-language model: image → image_caption, photo → photo_description.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { callModel } from './llm.ts';

const VLM_SYS =
  'You are a vision-language model that describes images accurately and concisely: main subjects, setting, composition, colours, lighting, style and mood. Describe only what is visible.';

/** Describe a generated SVG image (the SVG source is the image's exact encoding). */
export async function describeSvg(svg: string): Promise<string> {
  return (
    await callModel({
      actor: 'model_8 translate (caption)',
      system: VLM_SYS,
      prompt: `Here is an image encoded as SVG. Imagine how it renders and write a 2–3 sentence caption describing what it shows.\n\n${svg.slice(0, 30000)}`,
    })
  ).trim();
}

/** Describe an uploaded raster photo. The photo is written to a private temp dir that only the Read tool can access. */
export async function describePhoto(dataUrl: string): Promise<string> {
  const m = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('photo must be a PNG, JPEG or WebP data URL');
  const dir = await mkdtemp(join(tmpdir(), 'systemx-photo-'));
  const file = join(dir, `photo.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  try {
    await writeFile(file, Buffer.from(m[2], 'base64'));
    return (
      await callModel({
        actor: 'model_8 translate (photo)',
        system: VLM_SYS,
        prompt: `Use the Read tool to view the photograph at ${file}. Then reply with only a 2–4 sentence description of the photo, including where the main elements are located in the frame (left/right/top/bottom).`,
        imageDirs: [dir],
      })
    ).trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
