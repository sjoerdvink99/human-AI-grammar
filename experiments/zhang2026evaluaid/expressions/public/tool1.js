// tool_1 from the design: deterministic rendering (translate), similarity check (evaluate)
// and recording (execute). Pure functions return HTML/SVG strings so they can be tested in Node.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CRITERION_COLORS = ['#3b6fd8', '#c2410c', '#0f8a6a', '#8b3fc9', '#b8860b', '#d03b74', '#2a8fb0', '#6b7a1f'];
export const STANCE_COLORS = { meets: '#1a9a5b', partial: '#d39a12', misses: '#d0453b' };

export function criterionColor(rubric, criterionId) {
  const i = rubric?.criteria.findIndex((c) => c.id === criterionId) ?? -1;
  return CRITERION_COLORS[(i < 0 ? 0 : i) % CRITERION_COLORS.length];
}

// ---------- Process 2: [tool_1 translate] -> highlighted_essay ----------
// spans: evidence spans; snippets: essay snippets selected for feedback (process 6), shown underlined.
export function renderHighlightedEssay({ text, spans = [], considerations = [], rubric, activeConsiderationId, snippets = [] }) {
  const consById = new Map(considerations.map((c) => [c.id, c]));
  const marks = [
    ...spans.map((s, i) => ({ kind: 'span', i, start: s.start, end: s.end, s })),
    ...snippets.filter((s) => s.start >= 0).map((s, i) => ({ kind: 'snip', i, start: s.start, end: s.end })),
  ];
  const cuts = new Set([0, text.length]);
  for (const m of marks) { cuts.add(m.start); cuts.add(m.end); }
  const points = [...cuts].sort((a, b) => a - b);
  let html = '';
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k], b = points[k + 1];
    const seg = text.slice(a, b);
    const covering = marks.filter((m) => m.start <= a && m.end >= b);
    const ev = covering.filter((m) => m.kind === 'span');
    const snip = covering.some((m) => m.kind === 'snip');
    if (!ev.length && !snip) { html += esc(seg); continue; }
    const active = ev.filter((m) => m.s.considerationId === activeConsiderationId);
    const classes = [];
    let style = '';
    let title = '';
    if (ev.length) {
      const shown = active.length ? active[0] : ev[0];
      const cons = consById.get(shown.s.considerationId);
      const color = active.length ? STANCE_COLORS[shown.s.stance] || '#888' : criterionColor(rubric, cons?.criterionId);
      classes.push(active.length ? 'ev ev-active' : activeConsiderationId ? 'ev ev-dim' : 'ev');
      style = `--ev:${color}`;
      title = ev.map((m) => `${m.s.considerationId} (${m.s.stance}): ${m.s.note || ''}`).join('\n');
    }
    if (snip) classes.push('snip');
    const dataSpan = ev.length ? ` data-span="${(active[0] || ev[0]).i}"` : '';
    html += `<mark class="${classes.join(' ')}" style="${style}" title="${esc(title)}"${dataSpan}>${esc(seg)}</mark>`;
  }
  return html;
}

// ---------- Process 2: [tool_1 translate] -> evidence_map ----------
// Rows: considerations grouped by criterion. X: position in the essay. Marks: evidence spans by stance.
export function renderEvidenceMap({ text, spans = [], considerations = [], rubric, activeConsiderationId, width = 560 }) {
  const rowH = 16, labelW = 54, pad = 6;
  const plotW = width - labelW - pad * 2;
  const h = considerations.length * rowH + 22;
  const len = Math.max(1, text.length);
  const x = (pos) => labelW + pad + (pos / len) * plotW;
  let svg = `<svg class="evmap" viewBox="0 0 ${width} ${h}" width="100%" role="img" aria-label="Evidence map">`;
  considerations.forEach((c, r) => {
    const y = r * rowH;
    const active = c.id === activeConsiderationId;
    const color = criterionColor(rubric, c.criterionId);
    svg += `<g class="evrow${active ? ' active' : ''}" data-consideration="${esc(c.id)}">`;
    svg += `<rect x="0" y="${y}" width="${width}" height="${rowH}" class="evrow-bg"/>`;
    svg += `<rect x="2" y="${y + 4}" width="4" height="${rowH - 8}" fill="${color}"/>`;
    svg += `<text x="10" y="${y + rowH - 4}" class="evlabel">${esc(c.id)}</text>`;
    svg += `<line x1="${labelW + pad}" x2="${width - pad}" y1="${y + rowH / 2}" y2="${y + rowH / 2}" class="evaxis"/>`;
    spans.forEach((s, i) => {
      if (s.considerationId !== c.id) return;
      const x0 = x(s.start), w = Math.max(3, x(s.end) - x0);
      svg += `<rect class="evmark" data-span="${i}" x="${x0}" y="${y + 3}" width="${w}" height="${rowH - 6}" rx="2" fill="${STANCE_COLORS[s.stance] || '#888'}"><title>${esc(s.stance)}: ${esc(s.quote)}</title></rect>`;
    });
    svg += `<title>${esc(c.text)}</title></g>`;
  });
  const yb = considerations.length * rowH + 14;
  svg += `<text x="${labelW + pad}" y="${yb}" class="evtick">start of essay</text>`;
  svg += `<text x="${width - pad}" y="${yb}" class="evtick" text-anchor="end">end</text>`;
  return svg + '</svg>';
}

// ---------- Process 3: [tool_1 translate] -> grading_canvas ----------
// Essays placed on a similarity-to-baseline axis; baseline and current essay emphasized.
export function renderGradingCanvas({ essays, similarityScores, baselineId, currentId, width = 360 }) {
  if (!similarityScores?.length) return '<p class="muted">Choose a baseline essay to place every essay by similarity.</p>';
  const items = similarityScores
    .map((s) => ({ ...s, essay: essays.find((e) => e.id === s.essayId) }))
    .filter((s) => s.essay)
    .sort((a, b) => b.similarity - a.similarity);
  const minS = Math.min(...items.map((i) => i.similarity), 0.9);
  const lo = Math.max(0, Math.floor(minS * 20) / 20 - 0.05);
  const padL = 12, padR = 12, rowH = 22, top = 26;
  const plotW = width - padL - padR;
  const x = (v) => padL + ((v - lo) / (1 - lo)) * plotW;
  const h = top + items.length * rowH + 10;
  let svg = `<svg class="canvas" viewBox="0 0 ${width} ${h}" width="100%" role="img" aria-label="Grading canvas">`;
  for (let t = Math.ceil(lo * 10) / 10; t <= 1.0001; t += 0.1) {
    svg += `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${h - 6}" class="gridline"/>`;
    svg += `<text x="${x(t)}" y="${top - 10}" class="evtick" text-anchor="middle">${t.toFixed(1)}</text>`;
  }
  items.forEach((it, r) => {
    const y = top + r * rowH + rowH / 2;
    const isBase = it.essayId === baselineId, isCur = it.essayId === currentId;
    const cx = x(it.similarity);
    const anchor = cx > width * 0.6 ? 'end' : 'start';
    const tx = anchor === 'end' ? cx - 10 : cx + 10;
    svg += `<g class="dot${isCur ? ' current' : ''}${isBase ? ' baseline' : ''}" data-essay="${esc(it.essayId)}">`;
    svg += `<line x1="${padL}" x2="${cx}" y1="${y}" y2="${y}" class="stem"/>`;
    svg += isBase
      ? `<rect x="${cx - 6}" y="${y - 6}" width="12" height="12" class="mark"/>`
      : `<circle cx="${cx}" cy="${y}" r="6" class="mark"/>`;
    svg += `<text x="${tx}" y="${y + 4}" text-anchor="${anchor}" class="dotlabel">${esc(it.essay.title)}${isBase ? ' (baseline)' : ''} · ${it.similarity.toFixed(3)}</text>`;
    svg += `<title>${esc(it.essay.title)}: similarity ${it.similarity.toFixed(3)} to baseline</title></g>`;
  });
  return svg + '</svg>';
}

// ---------- Process 6: [tool_1 evaluate] -> ai_similarity ----------
// Word-level LCS ratio between the AI draft (feedback_1) and the teacher's edit (feedback_2).
// 1.0 = unchanged AI text, 0.0 = entirely rewritten.
export function aiSimilarity(aiText, editedText) {
  const tok = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
  const a = tok(aiText), b = tok(editedText);
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}

// ---------- Process 6: [tool_1 execute] -> recorded_feedback ----------
export async function recordFeedback(payload) {
  const r = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j.recordedFeedback;
}
