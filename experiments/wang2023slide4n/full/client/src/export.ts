import type { CellOutput, Slide } from '../../shared/types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function output(o: CellOutput): string {
  if (o.kind === 'image') {
    const src = o.mime === 'image/svg+xml' ? `data:image/svg+xml;utf8,${encodeURIComponent(o.data)}` : `data:${o.mime};base64,${o.data}`;
    return `<img src="${src}" style="width:100%;height:100%;object-fit:contain">`;
  }
  if (o.kind === 'table') return `<div class="tbl">${o.html.replace(/<script[\s\S]*?<\/script>/gi, '')}</div>`;
  return `<pre>${esc(o.text)}</pre>`;
}

/** Downloads the deck as a single self-contained HTML file (one 16:9 slide per section, arrow keys to navigate). */
export function exportDeckHtml(slides: Slide[], name: string) {
  const body = slides
    .map((s) => {
      const els = s.elements
        .map((e) => {
          const pos = `left:${e.x}%;top:${e.y}%;width:${e.w}%;height:${e.h}%`;
          const inner =
            e.type === 'title' ? `<h1>${esc(e.text)}</h1>` : e.type === 'text' ? `<p>${esc(e.text)}</p>` : e.type === 'bullets' ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : output(e.output);
          return `<div class="el ${e.type}" style="${pos}">${inner}</div>`;
        })
        .join('');
      return `<section class="slide">${els}</section>`;
    })
    .join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title><style>
body{margin:0;background:#222;font-family:system-ui,sans-serif}
.slide{position:relative;width:min(100vw,177.78vh);aspect-ratio:16/9;margin:2vh auto;background:#fff;container-type:inline-size;overflow:hidden}
.el{position:absolute;overflow:hidden}.title h1{margin:0;font-size:3.6cqw;color:#1f2937}
ul{margin:0;padding-left:1.2em;font-size:2cqw;line-height:1.45}li{margin-bottom:.4em}p{margin:0;font-size:1.8cqw;color:#374151}
pre{font-size:1.3cqw;margin:0;white-space:pre-wrap}.tbl{font-size:1.2cqw;overflow:hidden}.tbl table{border-collapse:collapse}.tbl td,.tbl th{border-bottom:1px solid #ddd;padding:.2em .5em}
</style></head><body>${body}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = name.replace(/\.ipynb$/, '') + '-slides.html';
  a.click();
  URL.revokeObjectURL(a.href);
}
