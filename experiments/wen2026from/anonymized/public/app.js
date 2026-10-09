// Frontend for System X. Human steps: specify r1, r3, r5, r7 (process 1) and r17 (process 2).
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  for (const k of kids.flat()) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
};
const INSTRUMENTS = ['piano', 'marimba', 'flute', 'strings', 'bell', 'synth'];

/** Application state, named after the design's identifiers. */
const state = {
  runId: null,
  r1: '',
  qa: [],          // [{q, a}] — q are r2/r4/r6, the accumulating answers are r3/r5/r7
  r8: null, r9: null, r10: null, r11: null, r12: null, r13: null, r14: null, r15: null, r16: null,
  takes: [],       // process 2 rounds: [{take, r17, r18}]
};

async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// ---------- Process 1, human/model dialogue (P1.1 – P1.6) ----------
$('#idea-form').addEventListener('submit', e => {
  e.preventDefault();
  state.r1 = $('#r1').value.trim();
  if (!state.r1) return;
  state.qa = [];
  state.runId = crypto.randomUUID();
  $('#r1').readOnly = true;
  $('#start-btn').disabled = true;
  $('#qa-list').innerHTML = '';
  $('#build-row').hidden = true;
  nextQuestion();
});

async function nextQuestion() {
  const n = state.qa.length + 1;
  const tag = ['r2', 'r4', 'r6'][n - 1];
  const li = el('li', {}, el('div', { class: 'bubble loading' }, `Thinking of question ${n} of 3…`));
  $('#qa-list').append(li);
  let q;
  try {
    q = (await api('/api/p1/question', { r1: state.r1, qa: state.qa })).question; // [model_1 generate]~
  } catch (err) {
    li.replaceChildren(el('div', { class: 'bubble err' }, err.message), el('button', { onclick: () => { li.remove(); nextQuestion(); } }, 'Try again'));
    return;
  }
  const input = el('input', { type: 'text', placeholder: 'Your answer', required: '' });
  const regen = el('button', { type: 'button', onclick: () => { li.remove(); nextQuestion(); } }, '↻ Different question');
  const form = el('form', {}, input, el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary' }, 'Answer'), regen));
  form.addEventListener('submit', e => {                                                     // [human specify]
    e.preventDefault();
    const a = input.value.trim();
    if (!a) return;
    state.qa.push({ q, a });
    form.replaceWith(el('div', { class: 'answered' }, a, ' ', el('span', { class: 'tag' }, ['r3', 'r5', 'r7'][n - 1])));
    if (state.qa.length < 3) nextQuestion();
    else { $('#build-row').hidden = false; $('#build-btn').disabled = false; }
  });
  li.replaceChildren(el('div', { class: 'bubble' }, q, ' ', el('span', { class: 'tag' }, tag)), form);
  input.focus();
}

// ---------- Process 1, automatic pipeline (P1.7 – P1.15) ----------
const STEPS = [
  { id: 'r8', actor: 'model_1 compose', title: 'Scene brief', run: () => api('/api/p1/brief', { r1: state.r1, qa: state.qa }) },
  { id: 'r9', actor: 'model_2 expand', title: 'Picture description', run: () => api('/api/p1/picture-prompt', { r8: state.r8 }) },
  { id: 'r10', actor: 'model_3 expand', title: 'Music brief', run: () => api('/api/p1/music-brief', { r8: state.r8, r9: state.r9 }) },
  { id: 'r11', actor: 'model_4 select', title: 'Instrument', run: () => api('/api/p1/instrument', { r8: state.r8, r9: state.r9, r10: state.r10 }) },
  { id: 'r12', actor: 'model_5 generate', title: 'Illustration (SVG)', run: () => api('/api/p1/picture', { runId: state.runId, r9: state.r9, r10: state.r10, r11: state.r11 }) },
  { id: 'r13', actor: 'tool_1 translate', title: 'Rasterised picture (PNG)', run: () => api('/api/p1/rasterize', { runId: state.runId }) },
  { id: 'r14', actor: 'model_6 generate', title: 'Theme (score → audio)', run: () => api('/api/p1/music', { runId: state.runId, r10: state.r10, r11: state.r11 }).then(r => ({ r14: r })) },
  { id: 'r15', actor: 'tool_1 translate', title: 'Encoded audio (WAV)', run: () => api('/api/p1/encode', { runId: state.runId }) },
  { id: 'r16', actor: 'tool_1 compose', title: 'Scene card', run: () => api('/api/p1/compose', { runId: state.runId, r11: state.r11, title: state.r8.title }) },
];

$('#build-btn').addEventListener('click', () => {
  $('#build-btn').disabled = true;
  $('#pipeline').hidden = false;
  $('#steps').replaceChildren(...STEPS.map(s => {
    s.li = el('li', {}, el('div', { class: 'step-head' }, el('strong', {}, s.title), el('span', { class: 'tag' }, s.id), el('span', { class: 'actor' }, `[${s.actor}]`), el('span', { class: 'status' }, 'waiting')), el('div', { class: 'out' }));
    return s.li;
  }));
  runPipeline(0);
});

async function runPipeline(from) {
  for (let i = from; i < STEPS.length; i++) {
    const s = STEPS[i];
    s.li.className = 'running';
    s.li.querySelector('.status').textContent = s.actor.startsWith('model') ? 'generating…' : 'working…';
    const t0 = performance.now();
    try {
      const out = await s.run();
      state[s.id] = out[s.id];
      if (s.id === 'r15') state.r15 = out.r15;
      s.li.className = 'done';
      s.li.querySelector('.status').textContent = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
      s.li.querySelector('.out').replaceChildren(render(s.id, out));
      // later steps that already ran are now stale — they will be re-run below
    } catch (err) {
      s.li.className = 'error';
      s.li.querySelector('.status').textContent = 'failed';
      s.li.querySelector('.out').replaceChildren(el('span', { class: 'err' }, err.message), ' ', el('button', { onclick: () => runPipeline(i) }, 'Retry from here'));
      return;
    }
  }
  // regeneration: each generative step can be rerun, recomputing everything downstream
  STEPS.forEach((s, i) => { if (s.actor.startsWith('model')) s.li.querySelector('.step-head').append(el('button', { class: 'regen', onclick: () => regenerateFrom(i) }, '↻')); });
  showStudio();
}

function regenerateFrom(i) {
  document.querySelectorAll('button.regen').forEach(b => b.remove());
  for (let j = i; j < STEPS.length; j++) { STEPS[j].li.className = ''; STEPS[j].li.querySelector('.status').textContent = 'waiting'; }
  state.runId = crypto.randomUUID();       // new run directory so earlier cards stay intact
  // the tool steps read files from the run directory, so restart at the earliest step that writes files
  const restart = Math.min(i, STEPS.findIndex(s => s.id === 'r12'));
  state.takes = [];
  $('#studio').hidden = true;
  runPipeline(restart);
}

function render(id, out) {
  const v = out[id];
  switch (id) {
    case 'r8': return el('dl', { class: 'record' },
      ...['title', 'setting', 'mood', 'time_of_day', 'story'].flatMap(k => [el('dt', {}, k.replace(/_/g, ' ')), el('dd', {}, v[k])]),
      el('dt', {}, 'characters'), el('dd', {}, v.characters.join('; ') || '—'),
      el('dt', {}, 'palette'), el('dd', {}, ...v.palette.map(c => el('span', { class: 'swatch', style: `background:${c}`, title: c }))));
    case 'r9': return el('p', {}, v);
    case 'r10': return el('dl', { class: 'record' }, ...Object.entries(v).flatMap(([k, x]) => [el('dt', {}, k.replace(/_/g, ' ')), el('dd', {}, x)]));
    case 'r11': return el('div', { class: 'chips' }, ...INSTRUMENTS.map(i => el('span', { class: i === v ? 'on' : '' }, i)));
    case 'r12': return el('div', { class: 'svgbox' }, el('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(v), alt: 'generated SVG' }),
      el('details', {}, el('summary', {}, `SVG source (${v.length} chars)`), el('pre', { style: 'white-space:pre-wrap;font-size:11px;max-height:200px;overflow:auto' }, v)));
    case 'r13': return el('div', {}, el('img', { src: v + '?t=' + Date.now(), alt: 'rasterised picture' }), el('div', { class: 'actor' }, `${(out.bytes / 1024).toFixed(0)} KB PNG`));
    case 'r14': return pianoRoll(v.score);
    case 'r15': return el('div', {}, el('audio', { controls: '', src: v }), el('span', { class: 'actor' }, ` ${out.seconds}s`));
    case 'r16': return el('div', {}, 'Ready — see below. ', el('a', { href: v.html, download: `${v.title}.html` }, 'Download card'));
  }
}

function pianoRoll(score) {
  const c = el('canvas', { class: 'roll', width: 700, height: 90 });
  const ctx = c.getContext('2d');
  const all = [...score.melody, ...score.bass].filter(n => n.midi !== null).map(n => n.midi);
  const lo = Math.min(...all) - 1, hi = Math.max(...all) + 1;
  const total = Math.max(...['melody', 'bass'].map(k => score[k].reduce((a, n) => a + n.beats, 0)));
  for (const [k, col] of [['bass', '#7a8fb0'], ['melody', '#e0703a']]) {
    let b = 0;
    ctx.fillStyle = col;
    for (const n of score[k]) {
      if (n.midi !== null) ctx.fillRect((b / total) * 700, 90 - ((n.midi - lo) / (hi - lo)) * 90, Math.max(2, (n.beats / total) * 700 - 1), 4);
      b += n.beats;
    }
  }
  return el('div', {}, c, el('div', { class: 'actor' }, `${score.melody.length} melody notes, ${score.bass.length} bass notes — orange melody, blue bass`));
}

// ---------- Process 2: duet studio (r16 + r17 → [tool_2 generate] → r18, loop) ----------
function showStudio() {
  const c = state.r16;
  $('#studio').hidden = false;
  $('#takes').replaceChildren();
  $('#card').replaceChildren(
    el('img', { src: c.image, alt: c.title }),
    el('div', {}, el('h3', {}, c.title, ' ', el('span', { class: 'tag' }, 'r16')), el('p', {}, 'Instrument: ', el('strong', {}, c.instrument)),
      el('audio', { controls: '', src: c.audio }), el('p', {}, el('a', { href: c.html, download: `${c.title}.html` }, 'Download scene card (HTML)'))));
  $('#rec-btn').textContent = '● Record';
  $('#studio').scrollIntoView({ behavior: 'smooth' });
}

let recorder = null, chunks = [], backingEl = null;
$('#rec-btn').addEventListener('click', async () => {
  if (recorder) { recorder.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { $('#rec-status').textContent = 'Microphone not available: ' + e.message; return; }
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    backingEl?.pause();
    recorder = null;
    $('#rec-btn').classList.remove('recording');
    $('#rec-btn').textContent = '● Record again';            // [human specify] closes the loop
    await submitTake(new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' }));
  };
  // play the theme quietly so the user can sing along (use headphones)
  backingEl = new Audio(state.r16.audio); backingEl.volume = 0.4; backingEl.play().catch(() => {});
  recorder.start();
  $('#rec-btn').classList.add('recording');
  $('#rec-btn').textContent = '■ Stop';
  $('#rec-status').textContent = 'Recording… (the theme plays along; headphones help)';
});

async function submitTake(blob) {
  const take = state.takes.length + 1;
  $('#rec-status').textContent = `Making duet ${take}…`;
  try {
    const wav = await blobToWav(blob);
    const res = await fetch(`/api/p2/duet/${state.r16.id}/${take}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    state.takes.push(out);
    $('#takes').prepend(el('li', {}, el('strong', {}, `Take ${take}`), ` · ${out.notes} notes · `,
      'your voice ', el('span', { class: 'tag' }, 'r17'), ' ', el('audio', { controls: '', src: out.r17 }), ' → duet ', el('span', { class: 'tag' }, 'r18'), ' ', el('audio', { controls: '', src: out.r18 })));
    $('#rec-status').textContent = out.notes ? '' : 'No clear pitch found — try humming louder and steadier.';
    $('#takes').querySelector('li audio:last-of-type').play().catch(() => {});
  } catch (e) { $('#rec-status').textContent = 'Failed: ' + e.message; }
}

/** Capture conversion: browser recording → 22.05 kHz mono 16-bit WAV. */
async function blobToWav(blob) {
  const ac = new AudioContext();
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer());
  ac.close();
  const sr = 22050;
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * sr), sr);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, s) => [...s].forEach((ch, i) => buf.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); buf.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true); buf.setUint32(24, sr, true);
  buf.setUint32(28, sr * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); w(36, 'data'); buf.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) buf.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return buf.buffer;
}
