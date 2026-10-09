// tool_1 — deterministic analysis steps shared by server and browser.
// Each exported function is named after the design step it implements.

export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const midiToName = (m) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const r = Math.round(m);
  return names[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
};

function median(arr) {
  const a = arr.filter((v) => v != null).sort((x, y) => x - y);
  if (!a.length) return null;
  const k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
}

/** tool_1 translate (r17 → r18): Hz contour → frame-level MIDI values (null = unvoiced). */
export function hzToMidiFrames(contour) {
  return {
    t0: contour.t0,
    hop: contour.hop,
    midi: contour.hz.map((h) => (h && h > 0 ? hzToMidi(h) : null)),
  };
}

/**
 * tool_1 translate (r6* → r7*): pitch contours → note events.
 * Notes are stored on the global timeline so that later segment edits (P2)
 * do not invalidate them (r7_1 is carried unchanged into P2–P4).
 */
export function contourToNotes(contours, { minDur = 0.1, jump = 0.8 } = {}) {
  const notes = [];
  for (const c of contours) {
    const { midi } = hzToMidiFrames(c);
    // 5-frame median smoothing over voiced frames
    const sm = midi.map((v, i) => (v == null ? null : median(midi.slice(Math.max(0, i - 2), i + 3))));
    let run = [];
    let runStart = 0;
    const flush = (endIdx) => {
      if (run.length) {
        const start = c.t0 + runStart * c.hop;
        const end = c.t0 + endIdx * c.hop;
        if (end - start >= minDur) notes.push({ start: +start.toFixed(3), end: +end.toFixed(3), midi: +median(run).toFixed(2) });
      }
      run = [];
    };
    for (let i = 0; i < sm.length; i++) {
      const v = sm[i];
      if (v == null) { flush(i); continue; }
      if (run.length && Math.abs(v - median(run)) > jump) flush(i);
      if (!run.length) runStart = i;
      run.push(v);
    }
    flush(sm.length);
  }
  notes.sort((a, b) => a.start - b.start);
  return notes;
}

/** tool_1 select (r12 → r13*): reference notes belonging to a segment. */
export function selectNotes(notes, seg) {
  return notes.filter((n) => {
    const mid = (n.start + n.end) / 2;
    return mid >= seg.start && mid <= seg.end;
  });
}

/** Notes whose centre lies inside a time×pitch region (r9). */
export function notesInRegion(notes, r) {
  return notes.filter((n) => {
    const mid = (n.start + n.end) / 2;
    return mid >= r.t0 && mid <= r.t1 && n.midi >= r.midiLo && n.midi <= r.midiHi;
  });
}

/**
 * tool_1 match (r9 + r5* + r7* → r10*): find passages whose melodic shape
 * resembles the brushed region, transposition-invariant.
 */
export function matchPassages(notes, region, segments = [], { maxResults = 12, threshold = 1.2 } = {}) {
  const query = notesInRegion(notes, region);
  if (query.length < 2) return { query, matches: [] };
  const n = query.length;
  const qStart = query[0].start;
  const qEnd = query[n - 1].end;
  const qIoi = [];
  for (let k = 1; k < n; k++) qIoi.push(Math.max(0.05, query[k].start - query[k - 1].start));
  const cands = [];
  for (let i = 0; i + n <= notes.length; i++) {
    const w = notes.slice(i, i + n);
    const wStart = w[0].start;
    const wEnd = w[n - 1].end;
    if (wEnd > qStart && wStart < qEnd) continue; // the query itself / overlapping
    if (wEnd - wStart > 3 * (qEnd - qStart) + 1) continue; // spans a long gap
    const diffs = w.map((x, k) => x.midi - query[k].midi);
    const transpose = diffs.reduce((a, b) => a + b, 0) / n;
    let shape = 0;
    for (const d of diffs) shape += Math.abs(d - transpose);
    shape /= n;
    let rhythm = 0;
    for (let k = 1; k < n; k++) {
      const ioi = Math.max(0.05, w[k].start - w[k - 1].start);
      rhythm += Math.abs(Math.log2(ioi / qIoi[k - 1]));
    }
    rhythm /= n - 1;
    const distance = shape + 0.5 * rhythm;
    if (distance <= threshold) {
      const seg = segments.find((s) => wStart >= s.start - 0.05 && wStart <= s.end);
      cands.push({
        start: wStart, end: wEnd,
        midiLo: Math.min(...w.map((x) => x.midi)), midiHi: Math.max(...w.map((x) => x.midi)),
        distance: +distance.toFixed(3), transpose: +transpose.toFixed(1), segmentId: seg ? seg.id : null,
      });
    }
  }
  cands.sort((a, b) => a.distance - b.distance);
  const matches = [];
  for (const c of cands) {
    if (matches.some((m) => c.start < m.end && c.end > m.start)) continue;
    matches.push(c);
    if (matches.length >= maxResults) break;
  }
  return { query, matches };
}

/** Signed cents difference user−ref, folded to the nearest octave (singers may sing an octave off). */
export function foldedCents(user, ref) {
  let c = (user - ref) * 100;
  c = ((c % 1200) + 1200) % 1200;
  if (c > 600) c -= 1200;
  return c;
}

/**
 * tool_1 evaluate (r16 + r13* + r18* → r19 + r20*).
 * takeMidi frames are timed relative to the segment start.
 */
export function evaluateTake(refNotes, takeMidi, seg, toleranceCents = 50) {
  const frames = []; // per-frame comparison, kept for compose/assign
  for (let i = 0; i < takeMidi.midi.length; i++) {
    const t = seg.start + takeMidi.t0 + i * takeMidi.hop;
    const ref = refNotes.find((n) => t >= n.start && t < n.end);
    if (!ref) continue;
    const u = takeMidi.midi[i];
    frames.push({ t: +t.toFixed(3), ref: ref.midi, user: u, cents: u == null ? null : +foldedCents(u, ref.midi).toFixed(1) });
  }
  const evaluation = { score: scoreAt(frames, toleranceCents), toleranceCents };
  // r20*: off-pitch regions (contiguous voiced frames beyond tolerance, ≥ 0.1 s)
  const deviations = [];
  let cur = null;
  for (const f of frames) {
    const off = f.cents != null && Math.abs(f.cents) > toleranceCents;
    if (off && cur && f.t - cur.lastT < 0.05) { cur.end = f.t; cur.lastT = f.t; cur.sum += f.cents; cur.n++; continue; }
    if (cur) { if (cur.end - cur.start >= 0.1) deviations.push(cur); cur = null; }
    if (off) cur = { start: f.t, end: f.t, lastT: f.t, sum: f.cents, n: 1 };
  }
  if (cur && cur.end - cur.start >= 0.1) deviations.push(cur);
  return {
    evaluation,
    deviations: deviations.map((d) => ({ start: d.start, end: d.end, meanCents: Math.round(d.sum / d.n) })),
    frames,
  };
}

/** Percentage of reference-note frames sung within tolerance. */
export function scoreAt(frames, toleranceCents) {
  if (!frames.length) return 0;
  const ok = frames.filter((f) => f.cents != null && Math.abs(f.cents) <= toleranceCents).length;
  return Math.round((100 * ok) / frames.length);
}

/**
 * tool_1 assign (r21 + r19 → r22*): one categorical label per reference note.
 * Labels: on-pitch | sharp | flat | missed.
 */
export function assignLabels(feedback, evaluation) {
  const tol = evaluation.toleranceCents;
  return feedback.refNotes.map((n, idx) => {
    const fs = feedback.frames.filter((f) => f.t >= n.start && f.t < n.end);
    const voiced = fs.filter((f) => f.cents != null);
    const coverage = fs.length ? voiced.length / fs.length : 0;
    const meanCents = voiced.length ? voiced.reduce((a, f) => a + f.cents, 0) / voiced.length : null;
    let label;
    if (coverage < 0.3 || meanCents == null) label = 'missed';
    else if (Math.abs(meanCents) <= tol) label = 'on-pitch';
    else label = meanCents > 0 ? 'sharp' : 'flat';
    return { noteIndex: idx, label, meanCents: meanCents == null ? null : Math.round(meanCents), coverage: +coverage.toFixed(2) };
  });
}

export const LABELS = ['on-pitch', 'sharp', 'flat', 'missed'];
