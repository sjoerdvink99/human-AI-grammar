// tool_4 for process 6: extract labels (r31*) from selected passages (r30*),
// evaluate them into aggregate stats (r32), translate stats into a chart (r33, SVG).

const POS = 'good great love happy glad kind warm bright safe friend thank thanks hope beautiful gentle wonderful yes help joy laugh smile treasure win welcome brave calm'.split(' ');
const NEG = 'bad sad fear afraid dark cold angry hate danger dead die lost alone cry pain no never hurt evil trap curse scream threat broken grim doom'.split(' ');

function words(text) {
  return (String(text).toLowerCase().match(/[a-z']+/g) || []);
}

export function extractLabels(passages) {
  return passages.map((p) => {
    const w = words(p.text);
    const pos = w.filter((x) => POS.includes(x)).length;
    const neg = w.filter((x) => NEG.includes(x)).length;
    return {
      passageId: p.id,
      sessionId: p.sessionId,
      speaker: p.speaker,
      kind: p.kind,
      sceneId: p.sceneId,
      words: w.length,
      questions: (String(p.text).match(/\?/g) || []).length,
      sentiment: w.length ? Math.round(((pos - neg) / Math.sqrt(w.length)) * 100) / 100 : 0,
    };
  });
}

function countBy(labels, key) {
  const out = {};
  for (const l of labels) out[l[key] || 'unknown'] = (out[l[key] || 'unknown'] || 0) + 1;
  return out;
}

export function evaluateLabels(labels, sceneNames = {}) {
  const n = labels.length;
  const wordsBySpeaker = {};
  const sentimentByScene = {};
  for (const l of labels) {
    wordsBySpeaker[l.speaker] = (wordsBySpeaker[l.speaker] || 0) + l.words;
    const s = sceneNames[l.sceneId] || l.sceneId || 'unknown';
    (sentimentByScene[s] ||= []).push(l.sentiment);
  }
  const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 100) / 100 : 0);
  return {
    passages: n,
    sessions: new Set(labels.map((l) => l.sessionId)).size,
    totalWords: labels.reduce((s, l) => s + l.words, 0),
    avgWords: n ? Math.round(labels.reduce((s, l) => s + l.words, 0) / n) : 0,
    questions: labels.reduce((s, l) => s + l.questions, 0),
    avgSentiment: avg(labels.map((l) => l.sentiment)),
    byKind: countBy(labels, 'kind'),
    bySpeaker: countBy(labels, 'speaker'),
    wordsBySpeaker,
    sentimentByScene: Object.fromEntries(Object.entries(sentimentByScene).map(([k, v]) => [k, avg(v)])),
  };
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function barPanel(title, data, x0, y0, width, { signed = false } = {}) {
  const entries = Object.entries(data);
  const rowH = 22;
  const labelW = 110;
  const barW = width - labelW - 50;
  const max = Math.max(1e-9, ...entries.map(([, v]) => Math.abs(v)));
  const zeroX = signed ? x0 + labelW + barW / 2 : x0 + labelW;
  const scale = signed ? barW / 2 / max : barW / max;
  let svg = `<text x="${x0}" y="${y0}" class="ct">${esc(title)}</text>`;
  if (signed) svg += `<line x1="${zeroX}" x2="${zeroX}" y1="${y0 + 8}" y2="${y0 + 8 + entries.length * rowH}" stroke="#999"/>`;
  entries.forEach(([k, v], i) => {
    const y = y0 + 12 + i * rowH;
    const w = Math.abs(v) * scale;
    const x = signed && v < 0 ? zeroX - w : zeroX;
    const color = signed ? (v < 0 ? '#c4553b' : '#3b82a0') : '#3b82a0';
    svg += `<text x="${x0}" y="${y + 13}" class="cl">${esc(k.length > 16 ? k.slice(0, 15) + '…' : k)}</text>`;
    svg += `<rect x="${x}" y="${y}" width="${Math.max(1, w)}" height="16" rx="3" fill="${color}"><title>${esc(k)}: ${v}</title></rect>`;
    svg += `<text x="${(signed && v < 0 ? x - 4 : x + w + 4)}" y="${y + 13}" class="cv" text-anchor="${signed && v < 0 ? 'end' : 'start'}">${v}</text>`;
  });
  return { svg, height: 20 + entries.length * rowH };
}

/** r33: translate r32 into a chart image (SVG). */
export function translateChart(stats) {
  const panels = [
    ['Passages by kind', stats.byKind, {}],
    ['Words by speaker', stats.wordsBySpeaker, {}],
    ['Avg. sentiment by scene', stats.sentimentByScene, { signed: true }],
  ];
  let y = 20;
  let body = '';
  for (const [title, data, opt] of panels) {
    if (!Object.keys(data).length) continue;
    const p = barPanel(title, data, 10, y, 420, opt);
    body += p.svg;
    y += p.height + 24;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 ${y}" width="440" height="${y}" role="img" aria-label="Passage statistics">
<style>.ct{font:600 13px system-ui;fill:#222}.cl{font:12px system-ui;fill:#444}.cv{font:11px system-ui;fill:#666}</style>${body}</svg>`;
}
