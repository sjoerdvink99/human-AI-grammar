// P8 [tool_1 compose]: bookmarked_evidence + notes → audit_report (multimodal HTML document).
import type { Evidence } from './types';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function composeReport(evidence: Evidence[], notes: string, meta: { prompts: string[]; date?: string }): string {
  const date = meta.date ?? new Date().toISOString().slice(0, 10);
  const paragraphs = notes.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
  const items = evidence
    .map((e, i) => `<figure><img src="${dataUri(e.svg)}" alt="${esc(e.caption)}"><figcaption>E${i + 1} · ${e.kind} · ${esc(e.caption)}</figcaption></figure>`)
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Audit report</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;color:#222;line-height:1.5}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
figure{margin:0;border:1px solid #ddd;border-radius:6px;padding:6px}figure img{width:100%;display:block}
figcaption{font-size:12px;color:#555;margin-top:4px}code{background:#f3f3f3;padding:1px 4px}</style></head>
<body><h1>Text-to-image audit report</h1>
<p><small>${esc(date)}</small></p>
<h2>Prompts audited</h2><ul>${meta.prompts.map((p) => `<li><code>${esc(p)}</code></li>`).join('')}</ul>
<h2>Findings</h2>${paragraphs || '<p><em>No notes.</em></p>'}
<h2>Evidence</h2><div class="grid">${items || '<p><em>No evidence bookmarked.</em></p>'}</div>
</body></html>`;
}
