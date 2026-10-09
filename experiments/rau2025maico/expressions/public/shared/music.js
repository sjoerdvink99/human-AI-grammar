// Shared deterministic "tool" code for System X.
// Used by the browser (analysis, layout, clustering, composition) and by the
// server (validation of model output, MIDI export). No dependencies.

// ---------------------------------------------------------------------------
// Formal notation: whitespace-separated events "C4:2", "F#4:1", "Bb3:4", "R:2"
// (pitch with octave, or a MIDI number, ':' duration in 16th-note steps).
// ---------------------------------------------------------------------------

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitchName(midi) {
  return NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function parsePitch(tok) {
  if (/^\d+$/.test(tok)) return Number(tok);
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(tok);
  if (!m) return null;
  let p = LETTER[m[1].toUpperCase()];
  if (m[2] === '#') p += 1;
  if (m[2] === 'b') p -= 1;
  return p + (Number(m[3]) + 1) * 12;
}

/** Parse notation into {notes:[{pitch,start,dur}], length, errors}. */
export function parseMelody(text) {
  const notes = [];
  const errors = [];
  let t = 0;
  for (const raw of String(text || '').trim().split(/[\s,|]+/)) {
    if (!raw) continue;
    const [p, d] = raw.split(':');
    const dur = d === undefined ? 1 : Number(d);
    if (!Number.isInteger(dur) || dur < 1 || dur > 32) { errors.push(raw); continue; }
    if (/^[Rr]$/.test(p)) { t += dur; continue; }
    const pitch = parsePitch(p);
    if (pitch === null || pitch < 0 || pitch > 127) { errors.push(raw); continue; }
    notes.push({ pitch, start: t, dur });
    t += dur;
  }
  return { notes, length: t, errors };
}

/** Serialize notes (monophonic, sorted) back to notation. */
export function toNotation(notes) {
  const out = [];
  let t = 0;
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    if (n.start > t) out.push(`R:${n.start - t}`);
    out.push(`${pitchName(n.pitch)}:${n.dur}`);
    t = n.start + n.dur;
  }
  return out.join(' ');
}

export function melodyLength(notes) {
  return notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
}

// ---------------------------------------------------------------------------
// P1 [tool modify]: validate generated samples (monophonic_samples_1 -> _2)
// ---------------------------------------------------------------------------

/**
 * @param {string} primerText
 * @param {string[]} continuations raw model output, one string per sample
 * @param {{steps:number, low:number, high:number}} settings
 * @returns {{samples: {text:string, notes:object[]}[], dropped: {text:string, reason:string}[]}}
 */
export function validateSamples(primerText, continuations, settings) {
  const primer = parseMelody(primerText);
  const maxLen = primer.length + settings.steps;
  const seen = new Set();
  const samples = [];
  const dropped = [];
  for (const raw of continuations) {
    const cont = parseMelody(raw);
    let notes = primer.notes.concat(
      cont.notes.map(n => ({ ...n, start: n.start + primer.length })),
    );
    // trim to requested length
    notes = notes.filter(n => n.start < maxLen).map(n => ({ ...n, dur: Math.min(n.dur, maxLen - n.start) }));
    // fold continuation pitches into the requested range by octaves
    notes = notes.map((n, i) => {
      if (i < primer.notes.length) return n;
      let p = n.pitch;
      while (p < settings.low && p + 12 <= 127) p += 12;
      while (p > settings.high && p - 12 >= 0) p -= 12;
      return { ...n, pitch: p };
    });
    const contNotes = notes.length - primer.notes.length;
    const text = toNotation(notes);
    if (cont.notes.length === 0) { dropped.push({ text: raw, reason: 'unparseable or empty' }); continue; }
    if (contNotes < 3) { dropped.push({ text: raw, reason: 'fewer than 3 new notes' }); continue; }
    if (seen.has(text)) { dropped.push({ text: raw, reason: 'duplicate' }); continue; }
    seen.add(text);
    samples.push({ text, notes });
  }
  return { samples, dropped };
}

// ---------------------------------------------------------------------------
// P2 [tool extract]: music_metrics
// ---------------------------------------------------------------------------

export const METRICS = [
  { key: 'notes', label: 'Note count' },
  { key: 'range', label: 'Pitch range (st)' },
  { key: 'meanPitch', label: 'Mean pitch' },
  { key: 'density', label: 'Notes per bar' },
  { key: 'meanInterval', label: 'Mean |interval|' },
  { key: 'maxLeap', label: 'Largest leap' },
  { key: 'stepwise', label: 'Stepwise motion' },
  { key: 'repetition', label: 'Repeated notes' },
  { key: 'restRatio', label: 'Rest ratio' },
  { key: 'rhythmVariety', label: 'Rhythm variety' },
  { key: 'pcEntropy', label: 'Pitch-class entropy' },
  { key: 'scaleFit', label: 'Scale fit' },
  { key: 'contour', label: 'Direction changes' },
];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export function intervals(notes) {
  const out = [];
  for (let i = 1; i < notes.length; i++) out.push(notes[i].pitch - notes[i - 1].pitch);
  return out;
}

export function bestKey(notes) {
  let best = { tonic: 0, fit: 0 };
  for (let tonic = 0; tonic < 12; tonic++) {
    const set = new Set(MAJOR.map(s => (s + tonic) % 12));
    const w = notes.reduce((a, n) => a + n.dur, 0) || 1;
    const fit = notes.reduce((a, n) => a + (set.has(n.pitch % 12) ? n.dur : 0), 0) / w;
    if (fit > best.fit) best = { tonic, fit };
  }
  return best;
}

export function extractMetrics(notes) {
  const n = notes.length;
  const len = melodyLength(notes) || 1;
  const pitches = notes.map(x => x.pitch);
  const iv = intervals(notes);
  const abs = iv.map(Math.abs);
  const sounding = notes.reduce((a, x) => a + x.dur, 0);
  const pc = new Array(12).fill(0);
  notes.forEach(x => { pc[x.pitch % 12] += 1; });
  let ent = 0;
  pc.forEach(c => { if (c) { const p = c / n; ent -= p * Math.log2(p); } });
  let changes = 0;
  const dirs = iv.filter(v => v !== 0).map(Math.sign);
  for (let i = 1; i < dirs.length; i++) if (dirs[i] !== dirs[i - 1]) changes++;
  return {
    notes: n,
    range: n ? Math.max(...pitches) - Math.min(...pitches) : 0,
    meanPitch: n ? pitches.reduce((a, b) => a + b, 0) / n : 0,
    density: (n / len) * 16,
    meanInterval: abs.length ? abs.reduce((a, b) => a + b, 0) / abs.length : 0,
    maxLeap: abs.length ? Math.max(...abs) : 0,
    stepwise: abs.length ? abs.filter(v => v > 0 && v <= 2).length / abs.length : 0,
    repetition: abs.length ? abs.filter(v => v === 0).length / abs.length : 0,
    restRatio: Math.max(0, 1 - sounding / len),
    rhythmVariety: new Set(notes.map(x => x.dur)).size,
    pcEntropy: ent,
    scaleFit: bestKey(notes).fit,
    contour: dirs.length > 1 ? changes / (dirs.length - 1) : 0,
  };
}

// ---------------------------------------------------------------------------
// [tool match]: similarities
// ---------------------------------------------------------------------------

export function normalizeColumns(rows, keys) {
  const stats = keys.map(k => {
    const vals = rows.map(r => r[k]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    return { k, min, span: max - min || 1 };
  });
  return rows.map(r => stats.map(s => (r[s.k] - s.min) / s.span));
}

export function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/**
 * Pairwise similarity in [0,1]: half normalised metric distance, half
 * sequence distance (edit distance on interval sequences, or a custom
 * `seqDistance(i,j)` in [0,1]).
 */
export function similarityMatrix(metricRows, keys, seqs, seqDistance) {
  const X = normalizeColumns(metricRows, keys);
  const n = X.length;
  const maxD = Math.sqrt(keys.length);
  const S = Array.from({ length: n }, () => new Array(n).fill(1));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let k = 0; k < keys.length; k++) d += (X[i][k] - X[j][k]) ** 2;
      const dm = Math.sqrt(d) / maxD;
      const ds = seqDistance
        ? seqDistance(i, j)
        : editDistance(seqs[i], seqs[j]) / Math.max(seqs[i].length, seqs[j].length, 1);
      const s = 1 - (0.5 * dm + 0.5 * ds);
      S[i][j] = S[j][i] = s;
    }
  }
  return S;
}

// ---------------------------------------------------------------------------
// [tool translate]: layout (classical MDS on 1 - similarity)
// ---------------------------------------------------------------------------

export function mdsLayout(S) {
  const n = S.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: 0, y: 0 }];
  const D2 = S.map(r => r.map(s => (1 - s) ** 2));
  const rowMean = D2.map(r => r.reduce((a, b) => a + b, 0) / n);
  const all = rowMean.reduce((a, b) => a + b, 0) / n;
  const B = D2.map((r, i) => r.map((d, j) => -0.5 * (d - rowMean[i] - rowMean[j] + all)));
  const vecs = [];
  const vals = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: n }, (_, i) => Math.sin(i * (c + 1) + 1) + 0.1);
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = B.map(r => r.reduce((a, b, j) => a + b * v[j], 0));
      for (let p = 0; p < vecs.length; p++) {
        const dot = w.reduce((a, b, j) => a + b * vecs[p][j], 0);
        for (let j = 0; j < n; j++) w[j] -= dot * vecs[p][j];
      }
      const norm = Math.sqrt(w.reduce((a, b) => a + b * b, 0)) || 1;
      lambda = norm;
      v = w.map(x => x / norm);
    }
    vecs.push(v);
    vals.push(Math.max(lambda, 0));
  }
  return vecs[0].map((_, i) => ({
    x: vecs[0][i] * Math.sqrt(vals[0]),
    y: vecs[1][i] * Math.sqrt(vals[1]),
  }));
}

// ---------------------------------------------------------------------------
// P5 [tool modify]: revised filters
// ---------------------------------------------------------------------------

export const DEFAULT_FILTERS = {
  minNotes: 0, maxNotes: 999, maxLeap: 24, minScaleFit: 0, maxRepetition: 1, low: 0, high: 127,
};

export function applyFilters(samples, filters) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  const kept = [];
  const removed = [];
  for (const s of samples) {
    const m = extractMetrics(s.notes);
    const pitches = s.notes.map(n => n.pitch);
    const reasons = [];
    if (m.notes < f.minNotes) reasons.push('too few notes');
    if (m.notes > f.maxNotes) reasons.push('too many notes');
    if (m.maxLeap > f.maxLeap) reasons.push('leap too large');
    if (m.scaleFit < f.minScaleFit) reasons.push('off-scale');
    if (m.repetition > f.maxRepetition) reasons.push('too repetitive');
    if (Math.min(...pitches) < f.low || Math.max(...pitches) > f.high) reasons.push('out of range');
    if (reasons.length) removed.push({ id: s.id, reasons });
    else kept.push(s);
  }
  return { kept, removed };
}

// ---------------------------------------------------------------------------
// P3 [tool assign]: clustering on similarities
// ---------------------------------------------------------------------------

export function kMedoids(S, k) {
  const n = S.length;
  k = Math.max(1, Math.min(k, n));
  const D = S.map(r => r.map(s => 1 - s));
  // farthest-first deterministic init starting from the most central point
  const central = D.map(r => r.reduce((a, b) => a + b, 0)).reduce((bi, v, i, arr) => (v < arr[bi] ? i : bi), 0);
  const med = [central];
  while (med.length < k) {
    let best = -1; let bestD = -1;
    for (let i = 0; i < n; i++) {
      const d = Math.min(...med.map(m => D[i][m]));
      if (d > bestD) { bestD = d; best = i; }
    }
    med.push(best);
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < 50; it++) {
    labels = D.map(r => med.reduce((bi, m, c) => (r[m] < r[med[bi]] ? c : bi), 0));
    let changed = false;
    for (let c = 0; c < k; c++) {
      const members = labels.map((l, i) => (l === c ? i : -1)).filter(i => i >= 0);
      if (!members.length) continue;
      const nm = members.reduce((bi, i) => {
        const cost = members.reduce((a, j) => a + D[i][j], 0);
        return cost < bi.cost ? { i, cost } : bi;
      }, { i: med[c], cost: Infinity }).i;
      if (nm !== med[c]) { med[c] = nm; changed = true; }
    }
    if (!changed) break;
  }
  return labels;
}

export function agglomerative(S, k) {
  const n = S.length;
  k = Math.max(1, Math.min(k, n));
  let clusters = Array.from({ length: n }, (_, i) => [i]);
  const D = S.map(r => r.map(s => 1 - s));
  const link = (a, b) => {
    let s = 0;
    for (const i of a) for (const j of b) s += D[i][j];
    return s / (a.length * b.length);
  };
  while (clusters.length > k) {
    let best = [0, 1]; let bestD = Infinity;
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        const d = link(clusters[a], clusters[b]);
        if (d < bestD) { bestD = d; best = [a, b]; }
      }
    }
    const [a, b] = best;
    clusters[a] = clusters[a].concat(clusters[b]);
    clusters.splice(b, 1);
  }
  const labels = new Array(n).fill(0);
  clusters.sort((x, y) => y.length - x.length).forEach((c, ci) => c.forEach(i => { labels[i] = ci; }));
  return labels;
}

/** P3 [tool extract]: mean metrics per selected cluster. */
export function clusterSummaries(metricRows, labels, selectedClusters, keys) {
  return selectedClusters.map(c => {
    const rows = metricRows.filter((_, i) => labels[i] === c);
    const mean = {};
    for (const k of keys) mean[k] = rows.length ? rows.reduce((a, r) => a + r[k], 0) / rows.length : 0;
    return { cluster: c, size: rows.length, mean };
  });
}

// ---------------------------------------------------------------------------
// P4: polyphony
// ---------------------------------------------------------------------------

function combinations(n, r) {
  const out = [];
  const rec = (start, acc) => {
    if (acc.length === r) { out.push(acc.slice()); return; }
    for (let i = start; i < n; i++) { acc.push(i); rec(i + 1, acc); acc.pop(); }
  };
  rec(0, []);
  return out;
}

function pitchAt(notes, t) {
  for (const n of notes) if (n.start <= t && t < n.start + n.dur) return n.pitch;
  return null;
}

const CONSONANT = new Set([0, 3, 4, 7, 8, 9]);

/** Arrange voices: highest mean on top, lower voices dropped by octaves to sit below. */
export function arrangeVoices(voiceNotes) {
  const withMean = voiceNotes.map((notes, idx) => ({
    idx, notes, mean: notes.reduce((a, n) => a + n.pitch, 0) / (notes.length || 1),
  })).sort((a, b) => b.mean - a.mean);
  for (let v = 1; v < withMean.length; v++) {
    let shift = 0;
    while (withMean[v].mean + shift > withMean[v - 1].mean - 5 && withMean[v].mean + shift - 12 >= 24) shift -= 12;
    withMean[v].notes = withMean[v].notes.map(n => ({ ...n, pitch: n.pitch + shift }));
    withMean[v].mean += shift;
  }
  return withMean;
}

export function polyMetrics(voices) {
  const len = Math.max(...voices.map(v => melodyLength(v)));
  let pairs = 0; let cons = 0; let crossings = 0; let parallels = 0;
  let prev = null;
  for (let t = 0; t < len; t++) {
    const ps = voices.map(v => pitchAt(v, t));
    for (let a = 0; a < ps.length; a++) {
      for (let b = a + 1; b < ps.length; b++) {
        if (ps[a] == null || ps[b] == null) continue;
        pairs++;
        if (CONSONANT.has(Math.abs(ps[a] - ps[b]) % 12)) cons++;
        if (ps[b] > ps[a]) crossings++;
        if (prev && prev[a] != null && prev[b] != null && (prev[a] !== ps[a] || prev[b] !== ps[b])) {
          const i0 = Math.abs(prev[a] - prev[b]) % 12;
          const i1 = Math.abs(ps[a] - ps[b]) % 12;
          if ((i0 === 7 && i1 === 7) || (i0 === 0 && i1 === 0)) parallels++;
        }
      }
    }
    prev = ps;
  }
  const onsets = voices.map(v => new Set(v.map(n => n.start)));
  const allOnsets = new Set(voices.flatMap(v => v.map(n => n.start)));
  let shared = 0;
  allOnsets.forEach(t => { if (onsets.every(s => s.has(t))) shared++; });
  const pitches = voices.flat().map(n => n.pitch);
  return {
    consonance: pairs ? cons / pairs : 0,
    crossings,
    parallelPerfects: parallels,
    rhythmicIndependence: allOnsets.size ? 1 - shared / allOnsets.size : 0,
    totalRange: pitches.length ? Math.max(...pitches) - Math.min(...pitches) : 0,
    density: (voices.reduce((a, v) => a + v.length, 0) / (len || 1)) * 16,
    voices: voices.length,
  };
}

export const POLY_METRICS = [
  { key: 'consonance', label: 'Consonance' },
  { key: 'crossings', label: 'Voice crossings' },
  { key: 'parallelPerfects', label: 'Parallel 5ths/8ves' },
  { key: 'rhythmicIndependence', label: 'Rhythmic independence' },
  { key: 'totalRange', label: 'Total range (st)' },
  { key: 'density', label: 'Notes per bar' },
];

/**
 * P4 [tool compose]: combine monophonic samples into polyphonic pieces.
 * Enumerates voice combinations, arranges registers, ranks by consonance and
 * keeps the best `maxPieces`.
 */
export function composePolyphonic(samples, { voices = 2, maxPieces = 30, maxCandidates = 2000 } = {}) {
  const combos = combinations(samples.length, voices).slice(0, maxCandidates);
  const pieces = combos.map(c => {
    const arranged = arrangeVoices(c.map(i => samples[i].notes));
    const voiceIds = arranged.map(a => samples[c[a.idx]].id);
    const voiceNotes = arranged.map(a => a.notes);
    return { voiceIds, voiceNotes, metrics: polyMetrics(voiceNotes) };
  });
  pieces.sort((a, b) => b.metrics.consonance - a.metrics.consonance);
  return pieces.slice(0, maxPieces).map((p, i) => ({ id: `P${i + 1}`, ...p }));
}

/** P4 [tool match]: graph of pieces sharing at least one voice. */
export function sharedVoiceLinks(pieces) {
  const links = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const shared = pieces[i].voiceIds.filter(v => pieces[j].voiceIds.includes(v));
      if (shared.length) links.push({ source: pieces[i].id, target: pieces[j].id, shared });
    }
  }
  return { nodes: pieces.map(p => p.id), links };
}

export function jaccard(a, b) {
  const A = new Set(a); const B = new Set(b);
  const inter = [...A].filter(x => B.has(x)).length;
  return inter / (new Set([...a, ...b]).size || 1);
}

// ---------------------------------------------------------------------------
// [tool execute]: Standard MIDI file writer (format 1, one track per voice)
// ---------------------------------------------------------------------------

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }

/** @param {object[][]} voices arrays of {pitch,start,dur} in 16th steps */
export function toMidi(voices, { bpm = 120 } = {}) {
  const tpq = 480;
  const step = tpq / 4;
  const tracks = [];
  const tempo = Math.round(60000000 / bpm);
  tracks.push([0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255, 0, 0xff, 0x2f, 0]);
  voices.forEach((notes, ch) => {
    const ev = [];
    for (const n of notes) {
      ev.push({ t: n.start * step, on: true, p: n.pitch });
      ev.push({ t: (n.start + n.dur) * step, on: false, p: n.pitch });
    }
    ev.sort((a, b) => a.t - b.t || (a.on === b.on ? 0 : a.on ? 1 : -1));
    const data = [];
    let last = 0;
    for (const e of ev) {
      data.push(...vlq(e.t - last), (e.on ? 0x90 : 0x80) | (ch & 15), e.p & 127, e.on ? 90 : 0);
      last = e.t;
    }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  });
  const bytes = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, tracks.length, (tpq >> 8) & 255, tpq & 255];
  for (const t of tracks) bytes.push(0x4d, 0x54, 0x72, 0x6b, ...u32(t.length), ...t);
  return new Uint8Array(bytes);
}
