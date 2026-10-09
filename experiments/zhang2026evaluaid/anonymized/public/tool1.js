// tool_1: deterministic client-side tool used for
//   P2 [tool_1 translate] -> r7 evidence view + r8 evidence map
//   P3 [tool_1 translate] -> r13 similarity chart
//   P6 [tool_1 evaluate]  -> r23 edit score
//   P6 [tool_1 execute]   -> r25 final review

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function findAll(text, needle) {
  const out = [];
  if (!needle) return out;
  let i = text.indexOf(needle);
  while (i >= 0) { out.push({ start: i, end: i + needle.length }); i = text.indexOf(needle, i + 1); }
  return out;
}

/**
 * r7: the document (r5) rendered with the evidence spans (r4*) of the selected aspect (r6)
 * highlighted; other aspects' evidence is shown faintly. Strength/weakness marks (r17*, r18*)
 * are underlined so the reviewer sees what they already marked.
 */
export function renderEvidenceView(doc, evidence, aspectId, marks = { strengths: [], weaknesses: [] }) {
  const text = doc.text;
  const layers = Array.from({ length: text.length }, () => ({ sel: false, other: false, s: false, w: false }));
  for (const e of evidence) for (let i = e.start; i < e.end && i < text.length; i++) layers[i][e.aspectId === aspectId ? 'sel' : 'other'] = true;
  for (const s of marks.strengths) for (const r of findAll(text, s)) for (let i = r.start; i < r.end; i++) layers[i].s = true;
  for (const w of marks.weaknesses) for (const r of findAll(text, w)) for (let i = r.start; i < r.end; i++) layers[i].w = true;
  const cls = (l) => [l.sel && 'ev-sel', !l.sel && l.other && 'ev-other', l.s && 'mk-s', l.w && 'mk-w'].filter(Boolean).join(' ');
  let html = '', run = '', cur = text.length ? cls(layers[0]) : '';
  const flush = () => { if (run) html += cur ? `<span class="${cur}">${esc(run)}</span>` : esc(run); run = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = cls(layers[i]);
    if (c !== cur) { flush(); cur = c; }
    run += text[i];
  }
  flush();
  return html.split('\n\n').map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}

/** r8: SVG minimap — one row per aspect, a tick for each evidence span at its position in the document. */
export function renderEvidenceMap(doc, aspects, evidence, aspectId) {
  const W = 520, rowH = 16, labelW = 40, H = Math.max(1, aspects.length) * rowH + 18;
  const len = doc.text.length || 1;
  const x = (pos) => labelW + (pos / len) * (W - labelW - 6);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Evidence positions per review question">`;
  aspects.forEach((a, i) => {
    const y = i * rowH;
    const on = a.id === aspectId;
    svg += `<g class="map-row" data-aspect="${a.id}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="${on ? 'var(--sel-bg)' : 'transparent'}"/>`;
    svg += `<text x="4" y="${y + 12}" class="map-label${on ? ' on' : ''}">${esc(a.id)}</text>`;
    svg += `<line x1="${labelW}" x2="${W - 6}" y1="${y + 8}" y2="${y + 8}" stroke="var(--rule)"/>`;
    for (const e of evidence.filter((ev) => ev.aspectId === a.id)) {
      svg += `<rect x="${x(e.start)}" y="${y + 3}" width="${Math.max(3, x(e.end) - x(e.start))}" height="10" rx="2" fill="${on ? 'var(--accent)' : 'var(--muted-mark)'}"><title>${esc(e.quote)}</title></rect>`;
    }
    svg += '</g>';
  });
  svg += `<text x="${labelW}" y="${H - 3}" class="map-axis">start</text><text x="${W - 6}" y="${H - 3}" text-anchor="end" class="map-axis">end of document</text></svg>`;
  return svg;
}

/** r13: horizontal bar chart of cosine similarities (r12*) between the passage and each document. */
export function renderSimilarityChart(similarities, currentDocId) {
  const W = 360, rowH = 26, labelW = 170, H = similarities.length * rowH + 20;
  const bw = W - labelW - 44;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Similarity of passage to each document">`;
  similarities.forEach((s, i) => {
    const y = i * rowH;
    const title = s.title.length > 24 ? s.title.slice(0, 23) + '…' : s.title;
    const own = s.docId === currentDocId;
    svg += `<text x="${labelW - 6}" y="${y + 16}" text-anchor="end" class="bar-label">${esc(title)}${own ? ' (this)' : ''}</text>`;
    svg += `<rect x="${labelW}" y="${y + 5}" width="${bw}" height="14" fill="var(--track)" rx="2"/>`;
    svg += `<rect x="${labelW}" y="${y + 5}" width="${Math.max(0, s.score) * bw}" height="14" rx="2" fill="${own ? 'var(--muted-mark)' : 'var(--accent)'}"><title>${esc(s.title)}: ${s.score.toFixed(3)}</title></rect>`;
    svg += `<text x="${labelW + bw + 4}" y="${y + 16}" class="bar-value">${s.score.toFixed(2)}</text>`;
  });
  svg += `<text x="${labelW}" y="${H - 4}" class="map-axis">0</text><text x="${labelW + bw}" y="${H - 4}" text-anchor="end" class="map-axis">1 (cosine)</text></svg>`;
  return svg;
}

/**
 * r23: how much of the chosen draft (r22_1) the reviewer changed in r22_2.
 * Word-level edit distance divided by the longer length, 0 = unchanged, 1 = fully rewritten.
 */
export function editScore(before, after) {
  const a = before.split(/\s+/).filter(Boolean), b = after.split(/\s+/).filter(Boolean);
  if (!a.length && !b.length) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] / Math.max(a.length, b.length);
}

/** r25: submit the approved review (r22_2 + r24) to the server and download it as Markdown. */
export async function exportReview({ doc, text, verdict }) {
  const res = await fetch('/api/reviews', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docId: doc.id, text, verdict }),
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  const md = `# Review: ${doc.title}\n\n_Submitted ${out.submittedAt}_\n\n${out.text}\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = `review-${doc.id}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return out;
}
