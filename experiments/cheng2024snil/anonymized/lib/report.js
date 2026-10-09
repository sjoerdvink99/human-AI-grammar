// [tool_5 compose]: narratives r18 + specs r20 + charts r22 + captions r23 + illustrations r14
//   -> report r24 (multimodal) + layout records r25*
// The same function recomposes r29 (P4, edited layout), r34 (P5) and r38 (P6).

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const paras = (t) => String(t || '').split(/\n\s*\n|\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim())}</p>`).join('');

/** Default r25 layout records derived from the template and the content. */
export function defaultLayout(content, template) {
  const blocks = [{ blockId: 'header', kind: 'header', sectionId: 'intro', width: 'full' }];
  const imgs = [...content.images];
  if (template.heroImage && imgs.length) blocks.push({ blockId: `image-${imgs.shift().id}`, kind: 'image', sectionId: 'intro', width: 'full' });
  content.sections.forEach((s, i) => {
    blocks.push({ blockId: `${s.id}-text`, kind: 'text', sectionId: s.id, width: template.textWidth });
    blocks.push({ blockId: `${s.id}-chart`, kind: 'chart', sectionId: s.id, width: template.chartWidth });
    if (imgs.length && i % 2 === 0) blocks.push({ blockId: `image-${imgs.shift().id}`, kind: 'image', sectionId: s.id, width: template.imageWidth });
  });
  imgs.forEach((img) => blocks.push({ blockId: `image-${img.id}`, kind: 'image', sectionId: null, width: template.imageWidth }));
  return blocks.map((b, order) => ({ ...b, order, visible: true }));
}

function blockHtml(b, content) {
  const sec = content.sections.find((s) => s.id === b.sectionId);
  if (b.kind === 'header') {
    return `<header class="r-header"><div class="r-kicker">${esc(content.datasetTitle)}</div><h1>${esc(content.title)}</h1>${content.lede ? `<p class="r-lede" data-edit="intro">${esc(content.lede)}</p>` : ''}</header>`;
  }
  if (b.kind === 'text' && sec) return `<section class="r-text" data-section="${esc(sec.id)}"><h2>${esc(sec.heading)}</h2><div class="r-narrative" data-section="${esc(sec.id)}">${paras(sec.narrative)}</div></section>`;
  if (b.kind === 'chart' && sec) return `<figure class="r-chart" data-section="${esc(sec.id)}">${sec.chartSvg}<figcaption>${esc(sec.caption)}</figcaption></figure>`;
  if (b.kind === 'image') {
    const img = content.images.find((i) => `image-${i.id}` === b.blockId);
    if (img) return `<figure class="r-image">${img.svg}</figure>`;
  }
  return '';
}

/** tool_5 compose */
export function composeReport(content, layout, template, versionId) {
  const r25 = layout || defaultLayout(content, template);
  const ordered = [...r25].sort((a, b) => a.order - b.order);
  const blocks = ordered.map((b) => ({ ...b, html: b.visible ? blockHtml(b, content) : '' }));
  const style = `--accent:${template.accent};--bg:${template.background};--font:${template.font};--heading-font:${template.headingFont};max-width:${template.maxWidth}px`;
  const html = `<article class="report genre-${template.genre} tone-${template.tone}" style='${style}'>${blocks.filter((b) => b.visible && b.html).map((b) => `<div class="r-block w-${b.width} k-${b.kind}" data-block="${esc(b.blockId)}">${b.html}</div>`).join('')}</article>`;
  const r24 = {
    id: versionId,
    title: content.title,
    template,
    content, // the inseparable parts of the multimodal artifact
    html,
  };
  return { report: r24, layout: r25 };
}
