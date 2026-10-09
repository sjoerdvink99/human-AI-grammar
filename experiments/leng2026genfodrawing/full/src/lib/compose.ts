// tool_2 compose: found_object + pencil_sketch → drawing_reference.
// Places the real object's cut-out on the pencil sketch at the object's layout position, so the
// user can preview how the finished drawing will look once the object lies on the paper.
import { CANVAS_H, CANVAS_W, type Box } from '../types.ts';
import { loadImage, makeCanvas } from './canvas.ts';

export async function composeDrawingReference(
  found_object: string,
  pencil_sketch: string,
  objectBox: Box,
  objectOpacity = 1,
): Promise<string> {
  const [c, ctx] = makeCanvas(CANVAS_W, CANVAS_H);
  ctx.drawImage(await loadImage(pencil_sketch), 0, 0, CANVAS_W, CANVAS_H);
  ctx.globalAlpha = objectOpacity;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 4;
  ctx.drawImage(
    await loadImage(found_object),
    objectBox.x * CANVAS_W,
    objectBox.y * CANVAS_H,
    objectBox.w * CANVAS_W,
    objectBox.h * CANVAS_H,
  );
  return c.toDataURL('image/png');
}
