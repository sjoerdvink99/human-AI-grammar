// [tool compose]  scene_segments* + book_images* -> picture_book (standalone, revisitable HTML storybook).
import fs from 'node:fs';
import path from 'node:path';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * @param {{title:string,text:string}[]} scenes
 * @param {{file:string,status:string}[]} images
 * @param {{clientName?:string,imagesDir:string}} opts
 * @returns {string} HTML document
 */
export function composePictureBook(scenes, images, { clientName = '', imagesDir }) {
  if (!scenes.length || scenes.length !== images.length) throw new Error('Every scene needs one illustration');
  const pages = scenes.map((scene, i) => {
    const im = images[i];
    let art = '<div class="missing">Illustration unavailable</div>';
    if (im?.status === 'done' && im.file) {
      const svg = fs.readFileSync(path.join(imagesDir, path.basename(im.file)), 'utf8');
      art = `<img alt="${esc(im.caption || scene.title)}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;
    }
    return `<section class="page"><div class="art">${art}</div><div class="words"><p class="num">${i + 1} / ${scenes.length}</p><h2>${esc(scene.title)}</h2><p>${esc(scene.text)}</p></div></section>`;
  }).join('\n');
  const title = clientName ? `${esc(clientName)}'s new dream` : 'My new dream';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
body{margin:0;font-family:Georgia,serif;background:#f6f1e7;color:#2d2a32}
header{text-align:center;padding:48px 16px 8px}header h1{font-weight:normal;font-size:2.2rem;margin:0}
.page{max-width:860px;margin:32px auto;background:#fff;border-radius:18px;box-shadow:0 6px 24px #0001;overflow:hidden;display:grid;grid-template-columns:1fr 1fr;page-break-after:always}
.art img{width:100%;height:100%;object-fit:cover;display:block;aspect-ratio:1}.missing{aspect-ratio:1;display:grid;place-items:center;background:#eee;color:#888}
.words{padding:32px;display:flex;flex-direction:column;justify-content:center}.words h2{font-weight:normal;margin:.2em 0}.words p{font-size:1.15rem;line-height:1.6}
.num{color:#998;font-size:.85rem!important}
@media(max-width:700px){.page{grid-template-columns:1fr}}
</style></head><body><header><h1>${title}</h1><p>A picture book to revisit your changed dream</p></header>
${pages}
<footer style="text-align:center;padding:24px;color:#998">Created ${new Date().toLocaleDateString()}</footer></body></html>`;
}
