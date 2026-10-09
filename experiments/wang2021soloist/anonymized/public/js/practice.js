// Process 4 (practice a phrase) and process 5 (adjust tolerance).
import { state, onChange } from './state.js';
import { drawRoll, pitchRange, setupCanvas, fmt, COLORS } from './roll.js';
import { player, escapeHtml } from './app.js';
import { recordWhile, processTake } from './media.js';
import { selectNotes, hzToMidiFrames, evaluateTake, assignLabels, scoreAt, LABELS, midiToName } from '/shared/analysis.js';

const $ = (id) => document.getElementById(id);
const P = state.practice;
let busy = false;
let takeAudio = null;

const setStatus = (html, spin = false) => ($('practiceStatus').innerHTML = (spin ? '<span class="spin"></span>' : '') + html);

export function refreshPracticeSegments() {
  const sel = $('practiceSeg');
  const cur = sel.value;
  sel.innerHTML = state.segments.map((s) => `<option value="${s.id}">${s.id} · ${fmt(s.start)}–${fmt(s.end)}</option>`).join('');
  if (state.segments.some((s) => s.id === cur)) sel.value = cur;
  choose(sel.value);
}

/** human select (r12) → tool_1 select (r13*). */
function choose(id) {
  const seg = state.segments.find((s) => s.id === id) || null;
  const changedSeg = !P.segment || !seg || P.segment.id !== seg.id || P.segment.start !== seg.start || P.segment.end !== seg.end;
  P.segment = seg ? { ...seg } : null;
  P.refNotes = seg ? selectNotes(state.notes, seg) : [];
  if (changedSeg) clearFeedback();
  drawRef();
}

function clearFeedback() {
  Object.assign(P, { take: null, evaluation: null, deviations: [], feedback: null, labels: [] });
  $('feedback').classList.add('hidden');
  setStatus('');
}

function drawRef() {
  const c = $('refRoll');
  if (c.offsetParent === null) return;
  if (!P.segment) { setupCanvas(c).ctx.clearRect(0, 0, c.width, c.height); return; }
  const { lo, hi } = pitchRange(P.refNotes);
  const t = player.time;
  drawRoll(c, { t0: P.segment.start, t1: P.segment.end, lo, hi, notes: P.refNotes, playhead: t >= P.segment.start && t <= P.segment.end ? t : null });
}

// tool_2 execute (→ r14): listen to the phrase clip.
async function listen() {
  if (!P.segment || busy) return;
  busy = true; setStatus('Playing phrase…');
  await player.playClip(P.segment, $('guideChk').checked ? 'both' : 'acc');
  busy = false; setStatus('');
}

// human generate (r15) → tool_2 execute (r16) → model_2 extract (r17) → tool_1 translate/evaluate → compose/assign/translate.
async function sing() {
  if (!P.segment || busy) return;
  if (!P.refNotes.length) return setStatus('This phrase has no reference notes.');
  busy = true;
  const seg = { ...P.segment };
  const btn = $('singBtn');
  try {
    btn.classList.add('on'); btn.textContent = '● Recording…';
    setStatus('Recording — sing along now.');
    const blob = await recordWhile(() => player.playClip(seg, $('guideChk').checked ? 'both' : 'acc')); // r15 while r14 plays
    btn.classList.remove('on'); btn.textContent = '● Sing';
    setStatus('Processing take…', true);
    const processed = await processTake(blob, Number($('latency').value) || 0, seg.end - seg.start); // r16
    setStatus('Extracting your pitch (model_2)…', true);
    const res = await fetch(`/api/projects/${state.project.id}/takes`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: processed.wav })
      .then((r) => r.json());
    if (res.error) throw new Error(res.error);
    const contour = res.contour;                                 // r17
    const takeMidi = hzToMidiFrames(contour);                    // r18 (tool_1 translate)
    const tol = Number($('tolerance').value);
    const ev = evaluateTake(P.refNotes, takeMidi, seg, tol);     // r19 + r20* (tool_1 evaluate)
    if (takeAudio) URL.revokeObjectURL(takeAudio.src);
    takeAudio = new Audio(URL.createObjectURL(processed.wav));
    P.take = { contour, takeMidi, provider: res.provider, degraded: res.degraded };
    P.evaluation = ev.evaluation;
    P.deviations = ev.deviations;
    P.feedback = composeFeedback(seg, P.refNotes, takeMidi, ev.frames); // r21 (tool_2 compose)
    P.labels = assignLabels(P.feedback, P.evaluation);           // r22* (tool_1 assign)
    renderFeedback();                                            // r23 (tool_2 translate)
    setStatus(`Take analysed (${escapeHtml(res.provider)}${res.degraded ? ', fallback used' : ''}).`);
  } catch (e) {
    btn.classList.remove('on'); btn.textContent = '● Sing';
    setStatus('Error: ' + escapeHtml(e.message || e));
  } finally {
    busy = false;
  }
}

/** tool_2 compose (→ r21): the feedback view model, take aligned on the global timeline. */
function composeFeedback(seg, refNotes, takeMidi, frames) {
  const contour = takeMidi.midi.map((m, i) => {
    const t = seg.start + takeMidi.t0 + i * takeMidi.hop;
    if (m == null) return { t, midi: null };
    // display the take in the reference octave (evaluation folds octaves too)
    const ref = refNotes.find((n) => t >= n.start && t < n.end) || nearest(refNotes, t);
    const shift = ref ? Math.round((ref.midi - m) / 12) * 12 : 0;
    return { t, midi: m + shift };
  });
  return { segment: seg, refNotes, contour, frames };
}
const nearest = (notes, t) => notes.reduce((b, n) => (!b || Math.abs(n.start - t) < Math.abs(b.start - t) ? n : b), null);

/** tool_2 translate (r21 + r22* + r19 → r23). */
function renderFeedback() {
  if (!P.feedback) return;
  $('feedback').classList.remove('hidden');
  const fb = P.feedback;
  $('scoreVal').textContent = P.evaluation.score;
  $('tolVal').textContent = P.evaluation.toleranceCents;
  const counts = Object.fromEntries(LABELS.map((l) => [l, 0]));
  P.labels.forEach((l) => counts[l.label]++);
  $('labelCounts').innerHTML = LABELS.map((l) => `<span style="--c:${COLORS[l]}">${l} ${counts[l]}</span>`).join('');
  const all = [...fb.refNotes, ...fb.contour.filter((p) => p.midi != null).map((p) => ({ midi: p.midi }))];
  const { lo, hi } = pitchRange(all, 1);
  const t = player.time;
  drawRoll($('feedbackRoll'), {
    t0: fb.segment.start, t1: fb.segment.end, lo, hi,
    notes: fb.refNotes, noteColor: (n, i) => COLORS[P.labels[i]?.label] || COLORS.note,
    contour: fb.contour, deviations: P.deviations, playhead: t >= fb.segment.start && t <= fb.segment.end ? t : null,
  });
  drawChart();
  $('deviationList').innerHTML = P.labels.filter((l) => l.label !== 'on-pitch').map((l) => {
    const n = fb.refNotes[l.noteIndex];
    return `<li><span class="mono">${fmt(n.start)}</span><span>${midiToName(n.midi)}</span><span style="color:${COLORS[l.label]}">${l.label}</span><span class="mono">${l.meanCents == null ? '' : (l.meanCents > 0 ? '+' : '') + l.meanCents + '¢'}</span></li>`;
  }).join('') || '<li>All notes on pitch at this tolerance.</li>';
}

function drawChart() {
  const c = $('feedbackChart');
  const { ctx, w, h } = setupCanvas(c);
  ctx.clearRect(0, 0, w, h);
  const n = P.labels.length;
  if (!n) return;
  const maxC = 300;
  const L = 34, mid = h / 2;
  const Y = (cents) => mid - (Math.max(-maxC, Math.min(maxC, cents)) / maxC) * (h / 2 - 8);
  const tol = P.evaluation.toleranceCents;
  ctx.fillStyle = 'rgba(76,195,138,0.12)';
  ctx.fillRect(L, Y(tol), w - L, Y(-tol) - Y(tol));
  ctx.strokeStyle = '#323a4b'; ctx.beginPath(); ctx.moveTo(L, mid); ctx.lineTo(w, mid); ctx.stroke();
  ctx.fillStyle = '#8d94a5'; ctx.font = '10px system-ui'; ctx.textBaseline = 'middle';
  for (const v of [300, 100, -100, -300]) ctx.fillText(`${v > 0 ? '+' : ''}${v}¢`, 2, Y(v));
  ctx.fillText('sharp', w - 30, 10); ctx.fillText('flat', w - 24, h - 8);
  const bw = (w - L) / n;
  P.labels.forEach((l, i) => {
    const x = L + i * bw + bw * 0.15;
    ctx.fillStyle = COLORS[l.label];
    if (l.meanCents == null) { ctx.fillRect(x, mid - 2, bw * 0.7, 4); return; }
    const y = Y(l.meanCents);
    ctx.fillRect(x, Math.min(y, mid), bw * 0.7, Math.max(2, Math.abs(y - mid)));
  });
}

/** Process 5 — human modify (r19_1 → r19_2), tool_1 assign (→ r22_2), tool_2 translate (→ r23_2). */
function onTolerance() {
  const tol = Number($('tolerance').value);
  $('tolVal').textContent = tol;
  if (!P.feedback) return;
  P.evaluation = { toleranceCents: tol, score: scoreAt(P.feedback.frames, tol) };
  P.labels = assignLabels(P.feedback, P.evaluation);
  renderFeedback();
}

async function playTake(withAcc) {
  if (!takeAudio || busy) return;
  const seg = P.feedback.segment;
  takeAudio.currentTime = 0;
  if (withAcc) { player.playClip(seg, 'acc'); player.video.addEventListener('playing', () => takeAudio.play(), { once: true }); }
  else takeAudio.play();
}

export function initPractice() {
  $('practiceSeg').addEventListener('change', (e) => choose(e.target.value));
  $('useSelected').addEventListener('click', () => { if (state.selectedSegId) { $('practiceSeg').value = state.selectedSegId; choose(state.selectedSegId); } });
  $('listenBtn').addEventListener('click', listen);
  $('singBtn').addEventListener('click', sing);
  $('tolerance').addEventListener('input', onTolerance);
  $('playTake').addEventListener('click', () => playTake(false));
  $('playTakeAcc').addEventListener('click', () => playTake(true));
  $('playRef').addEventListener('click', () => P.feedback && player.playClip(P.feedback.segment, 'mix'));
  onChange((w) => {
    if (w === 'segments') refreshPracticeSegments();
    if (w === 'selection' && state.selectedSegId && !busy && !P.feedback) { $('practiceSeg').value = state.selectedSegId; choose(state.selectedSegId); }
    if (w === 'tab' || w === 'resize') { drawRef(); renderFeedback(); }
  });
  (function loop() {
    if (!$('tab-practice').classList.contains('hidden') && player.playing) { drawRef(); if (P.feedback) renderFeedback(); }
    requestAnimationFrame(loop);
  })();
}
