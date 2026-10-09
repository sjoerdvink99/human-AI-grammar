// P5.4  r20* + r22* -> [tool compose] -> r23 (deterministic; no model involved)

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const svgDataUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * @param {string[]} pages r20*
 * @param {{svg:string, alt:string}[]} pageImages r22*
 * @returns {{pages:{number:number,text:string,svg:string,alt:string}[], html:string}} r23
 */
export function composeBook(pages, pageImages) {
  if (!Array.isArray(pages) || !Array.isArray(pageImages) || pages.length !== pageImages.length) {
    throw new Error('Every page needs exactly one picture');
  }
  const book = pages.map((text, i) => ({ number: i + 1, text, svg: pageImages[i].svg, alt: pageImages[i].alt || '' }));
  return { pages: book, html: bookToHtml(book) };
}

export function bookToHtml(book) {
  const pageHtml = book.map((p) => `
  <section class="page">
    <img src="${svgDataUrl(p.svg)}" alt="${esc(p.alt)}">
    <p>${esc(p.text)}</p>
    <span class="num">${p.number}</span>
  </section>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Our picture book</title>
<style>
  body{margin:0;background:#f4efe6;font-family:Georgia,serif;color:#2b2b2b}
  .page{max-width:720px;margin:32px auto;background:#fffdf8;border-radius:14px;box-shadow:0 4px 18px #0002;padding:24px;position:relative;page-break-after:always}
  .page img{width:100%;border-radius:10px;display:block}
  .page p{font-size:1.5rem;line-height:1.5;margin:20px 8px 8px}
  .num{position:absolute;bottom:10px;right:18px;color:#999}
</style></head><body>${pageHtml}
</body></html>`;
}
