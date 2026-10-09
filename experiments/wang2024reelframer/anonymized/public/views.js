// Pure rendering helpers (no DOM access) so they can be unit-tested in Node.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const BEAT_COLORS = ['#f6c85f', '#6fb1e7', '#9fd8a0', '#f29e8e', '#c7a2e8', '#f7b267', '#7ed6c9', '#e8a2c7', '#b5c96b', '#a0a8f0'];

/**
 * P1.8 [tool translate]: r4 plan + r6 story + r7* matches → r8 alignment view (visual).
 * Returns an SVG coverage chart and the story as HTML with matched spans highlighted.
 */
export function renderAlignment(plan, story, matches) {
  const beats = plan.beats;
  const colorOf = Object.fromEntries(beats.map((b, i) => [b.id, BEAT_COLORS[i % BEAT_COLORS.length]]));
  const totalLen = Math.max(1, story.length);

  // Chart: one row per beat; a strip showing where in the story the beat is realized.
  const rowH = 26, labelW = 30, stripW = 360, w = labelW + stripW + 70, h = beats.length * rowH + 24;
  const rows = beats.map((b, i) => {
    const y = 18 + i * rowH;
    const ms = matches.filter((m) => m.beatId === b.id);
    const covered = ms.length > 0;
    const marks = ms.map((m) => {
      const x = labelW + (m.start / totalLen) * stripW;
      const mw = Math.max(3, ((m.end - m.start) / totalLen) * stripW);
      return `<rect x="${x.toFixed(1)}" y="${y - 9}" width="${mw.toFixed(1)}" height="16" rx="2" fill="${colorOf[b.id]}" stroke="#0003"/>`;
    }).join('');
    return `<g class="beat-row" data-beat="${b.id}">
      <title>${esc(b.summary)}</title>
      <text x="0" y="${y + 4}" font-size="12" fill="#333">${i + 1}</text>
      <rect x="${labelW}" y="${y - 9}" width="${stripW}" height="16" fill="#f1f1f1" rx="2"/>
      ${marks}
      <text x="${labelW + stripW + 8}" y="${y + 4}" font-size="12" fill="${covered ? '#2e7d32' : '#c62828'}">${covered ? '✓ shown' : '✗ missing'}</text>
    </g>`;
  }).join('');
  const chartSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Where each plan beat appears in the story">
    <text x="${labelW}" y="10" font-size="10" fill="#777">story start</text>
    <text x="${labelW + stripW}" y="10" font-size="10" fill="#777" text-anchor="end">end</text>
    ${rows}</svg>`;

  // Highlighted story: non-overlapping spans, earliest first.
  const spans = [...matches].sort((a, b) => a.start - b.start);
  let html = '', pos = 0;
  for (const m of spans) {
    if (m.start < pos) continue;
    html += esc(story.slice(pos, m.start));
    const idx = beats.findIndex((b) => b.id === m.beatId);
    html += `<mark data-beat="${m.beatId}" style="background:${colorOf[m.beatId]}" title="Beat ${idx + 1}">${esc(story.slice(m.start, m.end))}</mark>`;
    pos = m.end;
  }
  html += esc(story.slice(pos));
  const coverage = beats.filter((b) => matches.some((m) => m.beatId === b.id)).length;
  return { chartSvg, storyHtml: html.replace(/\n/g, '<br>'), coverage, total: beats.length };
}

export const svgSrc = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
