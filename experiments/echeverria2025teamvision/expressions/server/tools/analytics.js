// [tool_2 …] deterministic analytics: extract tables from sensor data and translate them into SVG visuals.
// Every function is pure: same inputs -> same output.

export const NURSE_COLORS = ['#2a6fdb', '#e07a1f', '#2e9e6a', '#b23a8f', '#7a5cd6', '#c2a000', '#1a9fb0', '#8a5a2b'];
const W = 640, H = 400;
const FONT = 'font-family="Inter, Helvetica, Arial, sans-serif"';

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const r1 = (v) => Math.round(v * 10) / 10;

export function nurseColor(nurses, n) {
  const i = nurses.indexOf(n);
  return NURSE_COLORS[(i < 0 ? 0 : i) % NURSE_COLORS.length];
}

function frame(title, subtitle, body, w = W, h = H) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" ${FONT} role="img" aria-label="${esc(title)}">
<rect width="${w}" height="${h}" fill="#ffffff"/>
<text x="16" y="26" font-size="16" font-weight="600" fill="#1d2433">${esc(title)}</text>
<text x="16" y="44" font-size="11" fill="#5b6475">${esc(subtitle)}</text>
${body}
</svg>`;
}

function emptyVisual(title, subtitle, msg) {
  return frame(title, subtitle, `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="14" fill="#8a92a3">${esc(msg)}</text>`);
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const span = (iv) => (iv ? `${fmtTime(iv.start)}–${fmtTime(iv.end)}` : 'whole session');

// ---------- helpers on position_data ----------

/** Group position rows per nurse, sorted by t. */
export function trackByNurse(positionData) {
  const m = new Map();
  for (const r of positionData) {
    if (!m.has(r.nurse)) m.set(r.nurse, []);
    m.get(r.nurse).push(r);
  }
  for (const arr of m.values()) arr.sort((a, b) => a.t - b.t);
  return m;
}

/** Position of a nurse at time t (nearest sample within maxGap seconds), or null. */
export function positionAt(track, t, maxGap = 2) {
  if (!track || !track.length) return null;
  let lo = 0, hi = track.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  let best = track[lo];
  if (lo > 0 && Math.abs(track[lo - 1].t - t) < Math.abs(best.t - t)) best = track[lo - 1];
  return Math.abs(best.t - t) <= maxGap ? best : null;
}

export function zoneOf(layout, x, y) {
  for (const z of layout.zones || []) {
    if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
  }
  return null;
}

export const nursesOf = (positionData, speech = []) =>
  [...new Set([...positionData.map((r) => r.nurse), ...speech.map((r) => r.nurse)])].sort();

// ---------- P4: priority behaviours ----------

/** [tool_2 extract] position_data_1 -> priority_behaviours_1: time per nurse per zone. */
export function extractPriorityBehaviours(positionData, layout) {
  const out = [];
  for (const [nurse, track] of trackByNurse(positionData)) {
    const acc = new Map();
    let total = 0;
    for (let i = 0; i < track.length; i++) {
      const next = track[i + 1];
      const dt = next ? Math.min(next.t - track[i].t, 2) : 1;
      if (dt <= 0) continue;
      const z = zoneOf(layout, track[i].x, track[i].y);
      const key = z ? z.id : '_elsewhere';
      acc.set(key, (acc.get(key) || 0) + dt);
      total += dt;
    }
    for (const [zoneId, seconds] of acc) {
      const z = (layout.zones || []).find((q) => q.id === zoneId);
      out.push({
        nurse,
        zone: z ? z.name : 'Elsewhere',
        zoneId,
        seconds: r1(seconds),
        share: total ? +(seconds / total).toFixed(3) : 0,
        priority: !!(z && z.priority),
      });
    }
  }
  return out;
}

/** [tool_2 translate] priority_behaviours_1 -> priority_chart_1 (stacked horizontal bars). */
export function translatePriorityChart(rows, layout, interval) {
  const title = 'Priority behaviours — where each nurse spent time';
  const sub = `Share of time per zone, ${span(interval)}. Red = priority patient.`;
  if (!rows.length) return emptyVisual(title, sub, 'No position data in this interval');
  const nurses = [...new Set(rows.map((r) => r.nurse))].sort();
  const zoneOrder = [
    ...(layout.zones || []).filter((z) => z.priority).map((z) => z.id),
    ...(layout.zones || []).filter((z) => !z.priority).map((z) => z.id),
    '_elsewhere',
  ];
  const greys = ['#5b84c4', '#86a6d8', '#a9bfe3', '#c9d6ee', '#9aa7b8', '#b9c2cf', '#d3d9e2'];
  const reds = ['#d0342c', '#e86a5f', '#f19a8f'];
  let pi = 0, gi = 0;
  const colorOf = {};
  for (const id of zoneOrder) {
    const z = (layout.zones || []).find((q) => q.id === id);
    colorOf[id] = id === '_elsewhere' ? '#eceff3' : z.priority ? reds[pi++ % reds.length] : greys[gi++ % greys.length];
  }
  const left = 90, right = 90, top = 64, legendH = 56;
  const bw = W - left - right;
  const bh = Math.min(42, (H - top - legendH - 10) / nurses.length - 10);
  let body = '';
  nurses.forEach((n, i) => {
    const y = top + i * (bh + 10);
    body += `<text x="${left - 8}" y="${y + bh / 2 + 4}" text-anchor="end" font-size="13" fill="#1d2433">${esc(n)}</text>`;
    let x = left;
    const mine = rows.filter((r) => r.nurse === n).sort((a, b) => zoneOrder.indexOf(a.zoneId) - zoneOrder.indexOf(b.zoneId));
    for (const r of mine) {
      const w = r.share * bw;
      body += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(bh)}" fill="${colorOf[r.zoneId] || '#ccc'}" stroke="#fff"><title>${esc(`${n} · ${r.zone}: ${Math.round(r.seconds)} s (${Math.round(r.share * 100)}%)`)}</title></rect>`;
      if (w > 34) body += `<text x="${r1(x + w / 2)}" y="${r1(y + bh / 2 + 4)}" text-anchor="middle" font-size="10" fill="${r.priority ? '#fff' : '#1d2433'}">${Math.round(r.share * 100)}%</text>`;
      x += w;
    }
    const pr = mine.filter((r) => r.priority).reduce((s, r) => s + r.share, 0);
    body += `<text x="${left + bw + 8}" y="${y + bh / 2 + 4}" font-size="12" font-weight="600" fill="#d0342c">${Math.round(pr * 100)}% priority</text>`;
  });
  // legend
  let lx = 16;
  const ly = H - legendH + 14;
  let row = 0;
  for (const id of zoneOrder) {
    const z = (layout.zones || []).find((q) => q.id === id);
    const name = z ? z.name : 'Elsewhere';
    const wItem = 22 + name.length * 6.2;
    if (lx + wItem > W - 10) { lx = 16; row++; }
    body += `<rect x="${lx}" y="${ly + row * 18}" width="12" height="12" fill="${colorOf[id]}" stroke="#ccd"/><text x="${lx + 16}" y="${ly + row * 18 + 10}" font-size="11" fill="#3a4252">${esc(name)}</text>`;
    lx += wItem + 10;
  }
  return frame(title, sub, body);
}

// ---------- P5: ward map ----------

/**
 * [tool_2 compose] position_data_1 + speech_activity_1 + ward_layout_1 -> ward_map_1
 * @param layoutImage {{mime:string, base64:string}|null}
 */
export function composeWardMap(positionData, speechActivity, layout, layoutImage, interval) {
  const title = 'Ward map — movement and speech';
  const sub = `Trails per nurse; dots = positions while speaking. ${span(interval)}.`;
  const nurses = nursesOf(positionData, speechActivity);
  const top = 54, legendW = 110;
  const availW = W - 24 - legendW, availH = H - top - 12;
  const s = Math.min(availW / layout.width, availH / layout.height);
  const ox = 12, oy = top;
  const px = (x) => r1(ox + x * s), py = (y) => r1(oy + y * s);
  let body = '';
  if (layoutImage) {
    body += `<image href="data:${layoutImage.mime};base64,${layoutImage.base64}" x="${ox}" y="${oy}" width="${r1(layout.width * s)}" height="${r1(layout.height * s)}" preserveAspectRatio="none"/>`;
  } else {
    body += `<rect x="${ox}" y="${oy}" width="${r1(layout.width * s)}" height="${r1(layout.height * s)}" fill="#f6f7f9" stroke="#9aa3b2"/>`;
    for (const z of layout.zones || []) {
      body += `<rect x="${px(z.x)}" y="${py(z.y)}" width="${r1(z.w * s)}" height="${r1(z.h * s)}" fill="${z.priority ? '#fde8e6' : '#e9eef7'}" stroke="#b5bfcf"/><text x="${px(z.x) + 4}" y="${py(z.y) + 13}" font-size="10" fill="#5b6475">${esc(z.name)}</text>`;
    }
  }
  if (!positionData.length) {
    body += `<text x="${ox + (layout.width * s) / 2}" y="${oy + (layout.height * s) / 2}" text-anchor="middle" font-size="14" fill="#8a92a3">No position data in this interval</text>`;
  }
  const tracks = trackByNurse(positionData);
  for (const n of nurses) {
    const tr = tracks.get(n) || [];
    const c = nurseColor(nurses, n);
    if (tr.length > 1) body += `<polyline points="${tr.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="1.6" stroke-opacity="0.45" stroke-linejoin="round"/>`;
    const segs = speechActivity.filter((q) => q.nurse === n);
    for (const p of tr) {
      if (segs.some((q) => p.t >= q.start && p.t <= q.end)) {
        body += `<circle cx="${px(p.x)}" cy="${py(p.y)}" r="4" fill="${c}" fill-opacity="0.75" stroke="#fff" stroke-width="0.8"/>`;
      }
    }
    if (tr.length) {
      const last = tr[tr.length - 1];
      body += `<rect x="${px(last.x) - 5}" y="${py(last.y) - 5}" width="10" height="10" fill="${c}" stroke="#1d2433" stroke-width="1"><title>${esc(n)} at end</title></rect>`;
    }
  }
  nurses.forEach((n, i) => {
    const y = top + 10 + i * 20;
    body += `<circle cx="${W - legendW + 6}" cy="${y}" r="5" fill="${nurseColor(nurses, n)}"/><text x="${W - legendW + 16}" y="${y + 4}" font-size="12" fill="#1d2433">${esc(n)}</text>`;
  });
  const ly = top + 20 + nurses.length * 20;
  body += `<text x="${W - legendW}" y="${ly}" font-size="10" fill="#5b6475">● speaking</text><text x="${W - legendW}" y="${ly + 14}" font-size="10" fill="#5b6475">■ final position</text>`;
  return frame(title, sub, body);
}

// ---------- P6: sociogram ----------

/** [tool_2 extract] position_data_1 + speech_activity_1 -> speaking_interactions_1 */
export function extractSpeakingInteractions(positionData, speechActivity, { radius = 2, step = 0.5 } = {}) {
  const tracks = trackByNurse(positionData);
  const nurses = nursesOf(positionData, speechActivity);
  const acc = new Map();
  for (const seg of speechActivity) {
    const mine = tracks.get(seg.nurse);
    for (let t = seg.start; t < seg.end; t += step) {
      const a = positionAt(mine, t);
      if (!a) continue;
      for (const other of nurses) {
        if (other === seg.nurse) continue;
        const b = positionAt(tracks.get(other), t);
        if (!b) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) <= radius) {
          const k = `${seg.nurse}\u0000${other}`;
          acc.set(k, (acc.get(k) || 0) + Math.min(step, seg.end - t));
        }
      }
    }
  }
  return [...acc].map(([k, seconds]) => {
    const [from, to] = k.split('\u0000');
    return { from, to, seconds: r1(seconds) };
  }).sort((a, b) => b.seconds - a.seconds);
}

function arrowDefs(id, color) {
  return `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker></defs>`;
}

/** [tool_2 translate] speaking_interactions_1 -> sociogram_1 */
export function translateSociogram(interactions, speechActivity, nurses, interval) {
  const title = 'Sociogram — who spoke near whom';
  const sub = `Arrow A→B: A spoke while within 2 m of B (width = seconds). Node size = talk time. ${span(interval)}.`;
  if (!nurses.length) return emptyVisual(title, sub, 'No data in this interval');
  const cx = W / 2, cy = 225, R = 130;
  const pos = {};
  nurses.forEach((n, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / nurses.length;
    pos[n] = { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) };
  });
  const talk = Object.fromEntries(nurses.map((n) => [n, speechActivity.filter((s) => s.nurse === n).reduce((t, s) => t + s.end - s.start, 0)]));
  const maxTalk = Math.max(1, ...Object.values(talk));
  const maxW = Math.max(1, ...interactions.map((e) => e.seconds));
  const rad = (n) => 14 + 18 * Math.sqrt(talk[n] / maxTalk);
  let body = arrowDefs('arr-s', '#5b6475');
  for (const e of interactions) {
    const a = pos[e.from], b = pos[e.to];
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len, off = 7; // offset so A→B and B→A don't overlap
    const x1 = a.x + (dx / len) * rad(e.from) + nx * off, y1 = a.y + (dy / len) * rad(e.from) + ny * off;
    const x2 = b.x - (dx / len) * (rad(e.to) + 3) + nx * off, y2 = b.y - (dy / len) * (rad(e.to) + 3) + ny * off;
    const w = 1 + 7 * (e.seconds / maxW);
    body += `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="#5b6475" stroke-opacity="0.7" stroke-width="${r1(w)}" marker-end="url(#arr-s)"><title>${esc(`${e.from} → ${e.to}: ${Math.round(e.seconds)} s`)}</title></line>`;
    body += `<text x="${r1((x1 + x2) / 2 + nx * 8)}" y="${r1((y1 + y2) / 2 + ny * 8)}" font-size="10" fill="#3a4252" text-anchor="middle">${Math.round(e.seconds)}s</text>`;
  }
  for (const n of nurses) {
    const p = pos[n];
    body += `<circle cx="${r1(p.x)}" cy="${r1(p.y)}" r="${r1(rad(n))}" fill="${nurseColor(nurses, n)}" stroke="#fff" stroke-width="2"><title>${esc(`${n}: ${Math.round(talk[n])} s talking`)}</title></circle><text x="${r1(p.x)}" y="${r1(p.y + 4)}" text-anchor="middle" font-size="12" font-weight="600" fill="#fff">${esc(n)}</text>`;
  }
  if (!interactions.length) body += `<text x="${cx}" y="${H - 14}" text-anchor="middle" font-size="12" fill="#8a92a3">No speaking interactions within 2 m</text>`;
  return frame(title, sub, body);
}

// ---------- P7: communication network ----------

/**
 * [tool_2 extract] transcripts_1* + speech_codes_1* -> code_cooccurrences_1
 * Moving-window (stanza) co-occurrence: each utterance is connected with the codes of the previous `window-1` utterances.
 */
export function extractCodeCooccurrences(transcripts, speechCodes, { window = 3 } = {}) {
  const codeOf = new Map(speechCodes.map((c) => [c.utteranceId, c.code]));
  const seq = transcripts
    .filter((u) => codeOf.has(u.id))
    .sort((a, b) => a.start - b.start)
    .map((u) => codeOf.get(u.id));
  const freq = {};
  for (const c of seq) freq[c] = (freq[c] || 0) + 1;
  const pairs = new Map();
  for (let i = 0; i < seq.length; i++) {
    const seen = new Set();
    for (let j = Math.max(0, i - window + 1); j < i; j++) {
      const c = seq[j];
      if (c === seq[i] || seen.has(c)) continue;
      seen.add(c);
      const [a, b] = [seq[i], c].sort();
      const k = `${a}\u0000${b}`;
      pairs.set(k, (pairs.get(k) || 0) + 1);
    }
  }
  const edges = [...pairs].map(([k, count]) => {
    const [a, b] = k.split('\u0000');
    return { a, b, count };
  }).sort((x, y) => y.count - x.count);
  return { frequencies: freq, edges };
}

/** [tool_2 translate] code_cooccurrences_1 -> communication_network_1 (fixed circular layout over the full scheme). */
export function translateCommunicationNetwork(cooc, scheme, interval) {
  const title = 'Communication network — co-occurring speech codes';
  const sub = `Node size = utterances with that code; line width = co-occurrences (window of 3). ${span(interval)}.`;
  const total = Object.values(cooc.frequencies).reduce((a, b) => a + b, 0);
  if (!total) return emptyVisual(title, sub, 'No coded utterances in this interval');
  const codes = scheme.map((c) => c.code);
  const cx = W / 2, cy = 228, R = 132;
  const pos = {};
  codes.forEach((c, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / codes.length;
    pos[c] = { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a };
  });
  const maxF = Math.max(1, ...Object.values(cooc.frequencies));
  const maxE = Math.max(1, ...cooc.edges.map((e) => e.count));
  let body = '';
  for (const e of cooc.edges) {
    const a = pos[e.a], b = pos[e.b];
    if (!a || !b) continue;
    body += `<line x1="${r1(a.x)}" y1="${r1(a.y)}" x2="${r1(b.x)}" y2="${r1(b.y)}" stroke="#7a5cd6" stroke-opacity="${r1(0.25 + 0.6 * (e.count / maxE))}" stroke-width="${r1(1 + 9 * (e.count / maxE))}" stroke-linecap="round"><title>${esc(`${e.a} – ${e.b}: ${e.count}`)}</title></line>`;
  }
  for (const c of codes) {
    const p = pos[c], f = cooc.frequencies[c] || 0;
    const r = f ? 7 + 17 * Math.sqrt(f / maxF) : 5;
    const lx = p.x + Math.cos(p.a) * (r + 10), ly = p.y + Math.sin(p.a) * (r + 10) + 4;
    const anchor = Math.abs(Math.cos(p.a)) < 0.3 ? 'middle' : Math.cos(p.a) > 0 ? 'start' : 'end';
    body += `<circle cx="${r1(p.x)}" cy="${r1(p.y)}" r="${r1(r)}" fill="${f ? '#4b2fa8' : '#d7d2ea'}" stroke="#fff" stroke-width="2"><title>${esc(`${c}: ${f}`)}</title></circle>`;
    body += `<text x="${r1(lx)}" y="${r1(ly)}" text-anchor="${anchor}" font-size="12" fill="${f ? '#1d2433' : '#9aa3b2'}">${esc(c)} (${f})</text>`;
  }
  return frame(title, sub, body);
}

// ---------- P8: interval filtering helpers ----------

export function clipToInterval({ positionData, speechActivity, transcripts }, iv) {
  return {
    positionData: positionData.filter((r) => r.t >= iv.start && r.t <= iv.end),
    speechActivity: speechActivity
      .filter((s) => s.end > iv.start && s.start < iv.end)
      .map((s) => ({ ...s, start: Math.max(s.start, iv.start), end: Math.min(s.end, iv.end) })),
    transcripts: transcripts.filter((u) => u.start >= iv.start && u.start < iv.end),
  };
}

// ---------- CSV ----------

/** Parse position_data CSV with header containing t, nurse, x, y (any order; extra columns ignored). */
export function parsePositionCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new Error('Empty CSV');
  const head = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = (names) => head.findIndex((h) => names.includes(h));
  const it = idx(['t', 'time', 'timestamp', 'seconds']);
  const iN = idx(['nurse', 'participant', 'id', 'tag', 'person']);
  const ix = idx(['x']), iy = idx(['y']);
  if ([it, iN, ix, iy].some((i) => i < 0)) throw new Error('CSV needs columns t, nurse, x, y');
  const rows = [];
  for (const l of lines.slice(1)) {
    const c = l.split(',');
    if (c.length < head.length) continue;
    const row = { t: +c[it], nurse: c[iN].trim(), x: +c[ix], y: +c[iy] };
    if ([row.t, row.x, row.y].every(Number.isFinite) && row.nurse) rows.push(row);
  }
  return rows;
}
