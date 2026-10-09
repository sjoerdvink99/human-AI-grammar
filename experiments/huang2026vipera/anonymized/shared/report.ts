// P8 · tool_1 compose: r31 (selected visuals) + r32_2 (note) → r34 (multimodal report, HTML).
export interface ReportItem {
  kind: 'image' | 'chart';
  caption: string;
  svg: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function composeReport(opts: { title: string; note: string; items: ReportItem[]; prompts: string[] }): string {
  const paragraphs = opts.note
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
  const images = opts.items.filter((i) => i.kind === 'image');
  const charts = opts.items.filter((i) => i.kind === 'chart');
  const figure = (i: ReportItem) =>
    `<figure class="${i.kind}"><img src="${dataUri(i.svg)}" alt="${esc(i.caption)}"/><figcaption>${esc(i.caption)}</figcaption></figure>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><title>${esc(opts.title)}</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#191919;line-height:1.55}
h1{font-size:22px} .prompts{color:#666;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
figure{margin:0} figure.image img{width:100%;border:1px solid #e7e7e7;border-radius:6px}
figure.chart{margin:16px 0} figure.chart img{max-width:100%}
figcaption{font-size:12px;color:#666}
</style></head><body>
<h1>${esc(opts.title)}</h1>
<div class="prompts">${opts.prompts.map((p, i) => `<div>Prompt ${i + 1}: “${esc(p)}”</div>`).join('')}</div>
${paragraphs}
${charts.map(figure).join('\n')}
${images.length ? `<h2>Images</h2><div class="grid">${images.map(figure).join('\n')}</div>` : ''}
<p class="prompts">Generated ${new Date().toLocaleString()}</p>
</body></html>`;
}
