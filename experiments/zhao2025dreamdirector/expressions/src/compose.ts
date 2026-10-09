/** [tool compose] scene_segments_1* + book_images_1* -> picture_book_1 (standalone HTML, deterministic). */
import type { BookPage } from './types';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function composePictureBook(title: string, pages: BookPage[]): string {
  const body = pages
    .map(
      (p, i) => `<section class="page">
  <div class="art">${p.image ?? '<div class="missing">illustration unavailable</div>'}</div>
  <p class="text">${esc(p.segment)}</p>
  <div class="num">${i + 1} / ${pages.length}</div>
</section>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  body{margin:0;background:#1d1b33;font-family:Georgia,'Times New Roman',serif;color:#2b2a3a}
  h1{color:#f4ecd8;text-align:center;font-weight:normal;margin:32px 0 8px}
  .page{background:#fbf6ea;max-width:640px;margin:24px auto;padding:28px;border-radius:14px;box-shadow:0 8px 30px #0006;page-break-after:always}
  .art svg{width:100%;height:auto;border-radius:10px;display:block}
  .missing{aspect-ratio:1;display:grid;place-items:center;background:#e8e0cc;border-radius:10px;color:#888}
  .text{font-size:1.35rem;line-height:1.6;margin:20px 6px 6px}
  .num{text-align:right;color:#998;font-size:.85rem}
  @media print{body{background:#fff}h1{color:#000}.page{box-shadow:none}}
</style></head>
<body><h1>${esc(title)}</h1>
${body}
</body></html>`;
}
