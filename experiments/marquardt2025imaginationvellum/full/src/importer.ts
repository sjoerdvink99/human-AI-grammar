// Process 1 human compose: importing images onto the canvas.
import { downscaleDataUrl, readImageFile } from './raster.ts';
import { uid, useStore } from './store.ts';
import type { Point } from './types.ts';

export async function importImageFiles(files: File[], at: Point) {
  const st = useStore.getState();
  let offset = 0;
  for (const f of files) {
    const { src, w, h } = await readImageFile(f);
    const small = await downscaleDataUrl(src, w, h);
    const scale = 260 / Math.max(w, h);
    st.addItems([
      {
        id: uid('img'),
        kind: 'image',
        x: at.x + offset,
        y: at.y + offset,
        w: w * scale,
        h: h * scale,
        src: small,
        status: 'ready',
        createdAt: Date.now(),
        provenance: { op: 'import', sources: [], tags: [] },
      },
    ]);
    offset += 30;
  }
  st.commit('import image');
}
