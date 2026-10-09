import * as S from './sensing.js';

// ---------------- helpers ----------------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms); }
const loading = (msg) => `<p class="loading">${esc(msg)}</p>`;
const fmtDate = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Run an async model step with a loading state in `target` and errors shown instead of thrown. */
async function busy(target, msg, fn) {
  const prev = target.innerHTML; target.innerHTML = loading(msg);
  try { return await fn(); } catch (e) { target.innerHTML = prev; toast(`⚠ ${e.message}`, 6000); return null; }
}

// ---------------- app state ----------------
const st = {
  profile: null, memories: [], stories: [],
  p1: { prompt: "Help me figure out which everyday moments I'd like my journal to capture automatically.", questions: [], answers: [], candidates: [], picked: new Set() },
  p2: { prompt: 'Help me decide what I want my personal journal to be for.', purposes: [], purposeIdx: -1, samples: [], sampleIdx: -1 },
  selMemory: null, themes: [], pickedThemes: new Set(), selStory: null,
  pending: null, auto: { on: false, timer: null, lastCapture: 0, lastTick: Date.now(), busy: false }, manualMode: 'now',
};
async function refresh() {
  const s = await api('GET', '/api/state');
  Object.assign(st, { profile: s.profile, memories: s.memories, stories: s.stories });
}

// ---------------- voice input widget (r24, r37, r42 + model_4 transcript review) ----------------
function voiceInput({ placeholder = 'What you said (editable)…', submitLabel = 'Send', onSubmit, allowEmpty = false, extra }) {
  const w = el(`<div class="voice">
    <div class="row"><button class="rec-btn secondary">🎙 Record</button>${extra ? `<button class="extra">${esc(extra.label)}</button>` : ''}
      <span class="hint">${S.hasSpeechRecognition ? 'Speech is transcribed live. Check the text before sending.' : 'Live transcription is not available in this browser. Type what you said.'}</span></div>
    <textarea placeholder="${esc(placeholder)}"></textarea>
    <div class="row"><button class="send primary">${esc(submitLabel)}</button></div></div>`);
  const btn = $('.rec-btn', w), ta = $('textarea', w), send = $('.send', w);
  let session = null, audio = null;
  btn.onclick = async () => {
    if (!session) {
      try { session = await S.startVoice((t) => (ta.value = t)); } catch (e) { return toast(`Microphone: ${e.message}`); }
      audio = null; ta.value = ''; btn.textContent = '■ Stop'; btn.className = 'rec-btn rec'; send.disabled = true;
    } else {
      btn.disabled = true;
      const r = await session.stop(); session = null;
      audio = r.audio; if (r.transcript) ta.value = r.transcript;
      btn.disabled = false; btn.textContent = '🎙 Re-record'; btn.className = 'rec-btn secondary'; send.disabled = false;
      ta.focus();
    }
  };
  send.onclick = async () => {
    const text = ta.value.trim();
    if (!text && !allowEmpty) return toast('Record or type something first');
    send.disabled = true; btn.disabled = true;
    try { await onSubmit({ audio, transcript: text }); } finally { send.disabled = false; btn.disabled = false; }
  };
  if (extra) $('.extra', w).onclick = extra.onClick;
  return w;
}

// ================= Process 1: interview -> triggers =================
function renderP1() {
  const p = st.p1, body = $('#p1-body');
  body.innerHTML = '';
  // r1 instruction
  const r1 = el(`<div><textarea id="r1">${esc(p.prompt)}</textarea><div class="row"><button class="primary" id="gen-q">Ask me questions</button></div></div>`);
  body.append(r1);
  $('#gen-q', r1).onclick = () => busy(body, 'Writing interview questions…', async () => {
    p.prompt = $('textarea', r1).value; // r1 is detached while loading, so query the element itself
    const { questions } = await api('POST', '/api/p1/questions', { interviewPrompt: p.prompt });
    Object.assign(p, { questions, answers: questions.map(() => ''), candidates: [], picked: new Set() });
    renderP1();
  });
  // r2* -> human specify r3
  if (p.questions.length) {
    const qa = el(`<div class="qa"><h3>Interview</h3>${p.questions.map((q, i) => `<label>${esc(q)}</label><textarea data-i="${i}" rows="2">${esc(p.answers[i])}</textarea>`).join('')}
      <div class="row"><button class="primary" id="gen-t">Suggest triggers</button></div></div>`);
    qa.querySelectorAll('textarea').forEach((t) => (t.oninput = () => (p.answers[t.dataset.i] = t.value)));
    $('#gen-t', qa).onclick = () => busy($('#gen-t', qa).parentElement, 'Turning your answers into triggers…', async () => {
      const { candidateTriggers } = await api('POST', '/api/p1/triggers', { questions: p.questions, answers: p.answers });
      p.candidates = candidateTriggers; p.picked = new Set(candidateTriggers.map((t) => t.id));
      renderP1();
    });
    body.append(qa);
  }
  // r4* -> human select r5*
  if (p.candidates.length) {
    const c = el(`<div><h3>Candidate triggers (click to toggle)</h3><div class="chips"></div>
      <div class="row"><button class="primary" id="save-t">Use selected triggers</button><button id="add-t">Add to existing</button></div></div>`);
    for (const t of p.candidates) {
      const chip = el(`<span class="chip ${p.picked.has(t.id) ? 'on' : ''}"><span class="sig ${t.signal}">${t.signal}</span>${esc(t.label)} <small>${esc(t.keywords.join(', '))}</small></span>`);
      chip.onclick = () => { p.picked.has(t.id) ? p.picked.delete(t.id) : p.picked.add(t.id); chip.classList.toggle('on'); };
      $('.chips', c).append(chip);
    }
    const saveTriggers = async (merge) => {
      const sel = p.candidates.filter((t) => p.picked.has(t.id));
      if (!sel.length) return toast('Select at least one trigger');
      st.profile = await api('PUT', '/api/p1/triggers', { triggers: merge ? [...st.profile.triggers, ...sel] : sel });
      toast(`${st.profile.triggers.length} triggers active`); renderActiveTriggers();
    };
    $('#save-t', c).onclick = () => saveTriggers(false);
    $('#add-t', c).onclick = () => saveTriggers(true);
    body.append(c);
  }
  renderActiveTriggers();
}
function renderActiveTriggers() {
  const box = $('#p1-active'); box.innerHTML = '';
  const tr = st.profile?.triggers || [];
  if (!tr.length) box.innerHTML = '<span class="hint">None yet. Without triggers, only manual capture works.</span>';
  for (const t of tr) {
    const chip = el(`<span class="chip on" title="${esc(t.keywords.join(', '))}"><span class="sig ${t.signal}">${t.signal}</span>${esc(t.label)} <small>✕</small></span>`);
    $('small', chip).onclick = async () => {
      const rest = tr.filter((x) => x.id !== t.id);
      if (!rest.length) return toast('Keep at least one trigger');
      st.profile = await api('PUT', '/api/p1/triggers', { triggers: rest }); renderActiveTriggers();
    };
    box.append(chip);
  }
}

// ================= Process 2: purpose -> goal -> style =================
function renderP2() {
  const p = st.p2, pr = st.profile, body = $('#p2-body');
  body.innerHTML = '';
  const r6 = el(`<div><textarea>${esc(p.prompt)}</textarea><div class="row"><button class="primary">Suggest purposes</button></div></div>`);
  $('button', r6).onclick = () => busy(body, 'Thinking about purposes…', async () => {
    p.prompt = $('textarea', r6).value;
    const { purposes } = await api('POST', '/api/p2/purposes', { purposePrompt: p.prompt });
    Object.assign(p, { purposes, purposeIdx: -1, samples: [], sampleIdx: -1 }); renderP2();
  });
  body.append(r6);
  // r7* -> select r8 -> translate r9
  if (p.purposes.length) {
    const box = el('<div><h3>Purposes</h3></div>');
    p.purposes.forEach((txt, i) => {
      const o = el(`<label class="option ${p.purposeIdx === i ? 'on' : ''}">${esc(txt)}</label>`);
      o.onclick = () => { p.purposeIdx = i; renderP2(); };
      box.append(o);
    });
    const go = el('<div class="row"><button class="primary">Use this purpose</button></div>');
    $('button', go).disabled = p.purposeIdx < 0;
    $('button', go).onclick = () => busy(go, 'Writing your journal goal…', async () => {
      st.profile = await api('POST', '/api/p2/goal', { purposeChoice: p.purposes[p.purposeIdx] });
      p.purposes = []; p.samples = []; renderP2();
    });
    box.append(go); body.append(box);
  }
  // r9 shown (editable)
  if (pr.journalGoal) {
    const g = el(`<div><h3>Journal goal</h3><textarea id="goal">${esc(pr.journalGoal)}</textarea>
      <div class="row"><button id="save-goal">Save edits</button><button class="primary" id="gen-s">Show writing styles</button></div></div>`);
    $('#save-goal', g).onclick = async () => { st.profile = await api('PUT', '/api/p2/goal', { journalGoal: $('#goal').value }); toast('Goal saved'); };
    $('#gen-s', g).onclick = () => busy($('#gen-s', g).parentElement, 'Writing style samples…', async () => {
      const { samples } = await api('POST', '/api/p2/styles'); p.samples = samples; p.sampleIdx = -1; renderP2();
    });
    body.append(g);
  }
  // r10* -> select r11 -> translate r12
  if (p.samples.length) {
    const box = el('<div><h3>Pick a voice</h3></div>');
    p.samples.forEach((s, i) => {
      const o = el(`<label class="option ${p.sampleIdx === i ? 'on' : ''}"><b>${esc(s.style)}</b>${esc(s.text)}</label>`);
      o.onclick = () => { p.sampleIdx = i; renderP2(); };
      box.append(o);
    });
    const go = el('<div class="row"><button class="primary">Use this voice</button></div>');
    $('button', go).disabled = p.sampleIdx < 0;
    $('button', go).onclick = () => busy(go, 'Writing the style guide…', async () => {
      st.profile = await api('POST', '/api/p2/style-guide', { styleChoice: p.samples[p.sampleIdx] });
      p.samples = []; renderP2();
    });
    box.append(go); body.append(box);
  }
  if (pr.styleGuide) {
    const g = el(`<div><h3>Style guide${pr.style ? ` · ${esc(pr.style.style)}` : ''}</h3><textarea id="sg" rows="5">${esc(pr.styleGuide)}</textarea>
      <div class="row"><button>Save edits</button></div></div>`);
    $('button', g).onclick = async () => { st.profile = await api('PUT', '/api/p2/goal', { styleGuide: $('#sg').value }); toast('Style guide saved'); };
    body.append(g);
  }
}

// ---------------- saved places (input to tool_3) ----------------
function renderPlaces() {
  const box = $('#places'); box.innerHTML = '';
  const places = st.profile.savedPlaces || [];
  places.forEach((p, i) => {
    const r = el(`<div class="place-row"><input value="${esc(p.name)}" placeholder="name"><input value="${p.lat}" placeholder="lat"><input value="${p.lon}" placeholder="lon"><input value="${p.radius || 150}" placeholder="radius m"><button>✕</button></div>`);
    const ins = r.querySelectorAll('input');
    ins.forEach((inp) => (inp.onchange = () => { places[i] = { name: ins[0].value, lat: +ins[1].value, lon: +ins[2].value, radius: +ins[3].value || 150 }; savePlaces(places); }));
    $('button', r).onclick = () => { places.splice(i, 1); savePlaces(places); };
    box.append(r);
  });
  const add = el('<div class="row"><input id="pl-name" placeholder="Place name, e.g. Home" style="max-width:220px"><button>Add current location</button></div>');
  $('button', add).onclick = async () => {
    const name = $('#pl-name').value.trim(); if (!name) return toast('Name the place');
    const loc = await S.getLocation(); if (!loc) return toast('Location unavailable');
    savePlaces([...places, { name, lat: loc.lat, lon: loc.lon, radius: 150 }]);
  };
  box.append(add);
}
async function savePlaces(savedPlaces) { st.profile = await api('PUT', '/api/profile', { savedPlaces }); renderPlaces(); }

// ================= Process 3 + 4: capture =================
const video = $('#video');
$('#cam-toggle').onclick = async () => {
  if (S.cameraOn()) { S.stopCamera(); S.stopMic(); stopAuto(); $('#cam-toggle').textContent = 'Start camera + mic'; $('#no-cam').hidden = false; return; }
  try {
    await S.startCamera(video); $('#static-frame').hidden = true; video.hidden = false; $('#no-cam').hidden = true;
  } catch (e) { toast(`Camera: ${e.message}. You can upload a photo instead.`); }
  try { await S.startMic(); } catch (e) { toast(`Microphone: ${e.message}`); }
  $('#cam-toggle').textContent = 'Stop camera + mic';
};
$('#frame-upload').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = $('#static-frame');
  img.onload = () => { S.setStaticFrame(img); img.hidden = false; video.hidden = true; $('#no-cam').hidden = true; };
  img.src = URL.createObjectURL(f);
  S.startMic().catch(() => {});
};
$('#man-loc-set').onclick = () => { S.setManualLocation({ lat: +$('#man-lat').value, lon: +$('#man-lon').value, accuracy: null }); toast('Manual location set'); };
document.querySelectorAll('#manual-mode button').forEach((b) => (b.onclick = () => {
  st.manualMode = b.dataset.mode; document.querySelectorAll('#manual-mode button').forEach((x) => x.classList.toggle('active', x === b));
}));

// Process 4: human specify r25 (capture mode) -> tool_1 execute
$('#manual-capture').onclick = async () => {
  if (!S.hasFrameSource()) return toast('Start the camera or upload a photo first');
  if (st.pending) return toast('Finish the pending moment first');
  if (st.manualMode === 'timer3') {
    for (let i = 3; i > 0; i--) { showCue(`<div style="font-size:64px">${i}</div>`); await new Promise((r) => setTimeout(r, 1000)); }
  }
  await captureMoment({ decision: 'manual', mode: st.manualMode }, null);
};

// Process 3: periodic sensing -> labels -> tool_1 evaluate
$('#auto-toggle').onclick = () => (st.auto.on ? stopAuto() : startAuto());
function startAuto() {
  if (!S.hasFrameSource()) return toast('Start the camera or upload a photo first');
  if (!st.profile.triggers.length) return toast('Set up triggers in Setup first');
  st.auto.on = true; st.auto.lastTick = Date.now();
  $('#auto-toggle').textContent = '■ Stop auto-capture';
  tick();
}
function stopAuto() {
  st.auto.on = false; clearTimeout(st.auto.timer);
  $('#auto-toggle').textContent = '▶ Start auto-capture'; $('#auto-status').textContent = '';
}
async function tick() {
  if (!st.auto.on) return;
  const interval = Math.max(10, +$('#interval').value || st.profile.settings.intervalSec);
  const schedule = () => { if (st.auto.on) st.auto.timer = setTimeout(tick, interval * 1000); };
  if (st.pending || st.auto.busy) { $('#auto-status').textContent = 'paused while a moment is pending'; return schedule(); }
  const cooldown = st.profile.settings.cooldownSec * 1000 - (Date.now() - st.auto.lastCapture);
  st.auto.busy = true; $('#auto-status').textContent = 'sensing…';
  try {
    const since = st.auto.lastTick; st.auto.lastTick = Date.now();
    const frame = S.grabFrame(640);                                  // r13
    const [location, ambient] = await Promise.all([S.getLocation(), S.sampleAmbient(3000)]); // r14, r15
    const speech = { transcript: S.speechSince(since), features: ambient?.features }; // r16
    const res = await api('POST', '/api/p3/sense', { frame, location, ambient: ambient && { features: ambient.features }, speech });
    renderSense(res, speech.transcript);
    if (res.decision.decision === 'capture') {
      if (cooldown > 0) $('#auto-status').textContent = `match (${res.decision.triggerLabel}) but cooling down ${Math.ceil(cooldown / 1000)} s`;
      else { st.auto.lastCapture = Date.now(); await captureMoment(res.decision, ambient, location); }
    } else $('#auto-status').textContent = `last check ${new Date().toLocaleTimeString()} · no trigger matched`;
  } catch (e) { $('#auto-status').textContent = `error: ${e.message}`; }
  st.auto.busy = false;
  schedule();
}
function renderSense(r, transcript) {
  const chips = (arr) => arr.length ? arr.map((x) => `<span class="chip">${esc(x)}</span>`).join(' ') : '<span class="hint">—</span>';
  $('#sense-panel').innerHTML = `<table class="labels">
    <tr><td>Visual (model 1)</td><td>${chips(r.visualLabels)}</td></tr>
    <tr><td>Speech (model 2)</td><td>${chips([r.speechLabel])} ${transcript ? `<div class="hint">“${esc(transcript.slice(-160))}”</div>` : ''}</td></tr>
    <tr><td>Sound (model 3)</td><td>${chips(r.soundLabels)}</td></tr>
    <tr><td>Place (tool)</td><td>${chips([r.placeLabel])}</td></tr>
    <tr><td>Decision</td><td><span class="decision ${r.decision.decision}">${r.decision.decision}</span>
      ${r.decision.triggerLabel ? ` — trigger “${esc(r.decision.triggerLabel)}” matched “${esc(r.decision.matched)}”` : ''} <span class="hint">(${(r.ms / 1000).toFixed(1)} s)</span></td></tr></table>`;
}

function showCue(html, flash = false) {
  const c = $('#cue'); c.innerHTML = html; c.hidden = false;
  c.classList.remove('flash'); if (flash) { void c.offsetWidth; c.classList.add('flash'); }
}
const hideCue = () => ($('#cue').hidden = true);

// tool_1 execute -> r22 photo + r23 visual cue; then human specify r24 voice note
async function captureMoment(trigger, ambient, location) {
  const photo = S.tool1_executeCapture();
  const time = Date.now();
  const reason = trigger.decision === 'manual' ? 'Moment captured' : `✨ ${esc(trigger.triggerLabel)}`;
  showCue(`<div style="font-size:26px">${reason}</div><div>Tell me about it — record a voice note →</div>`, true);
  try { navigator.vibrate?.(200); } catch {}
  st.pending = { photo, time, trigger, ambient, location };
  // ambient (r15) and location (r26) for manual captures are sampled now
  const extras = Promise.all([
    location ? location : S.getLocation(),
    ambient ? ambient : S.micOn() ? S.sampleAmbient(3000) : null,
  ]).then(([loc, amb]) => { if (st.pending) Object.assign(st.pending, { location: loc, ambient: amb }); });
  renderPending(extras);
}
function renderPending(extras) {
  const p = st.pending, box = $('#pending');
  box.innerHTML = '';
  box.append(el(`<div><img class="thumb" src="${p.photo}"><p class="hint">${fmtDate(p.time)} · ${p.trigger.decision === 'manual' ? 'manual capture' : `trigger: ${esc(p.trigger.triggerLabel)}`}</p></div>`));
  const submit = async ({ audio, transcript }) => {
    await extras;
    hideCue();
    const panel = el(`<div>${loading('Transcribing, captioning, listening, and writing your entry…')}</div>`);
    box.innerHTML = ''; box.append(panel);
    try {
      const { memory, trace } = await api('POST', '/api/p5/moments', {
        photo: p.photo, voiceNote: audio, transcriptHint: transcript, time: p.time, location: p.location, trigger: p.trigger,
        ambientAudio: p.ambient?.clip, ambientFeatures: p.ambient?.features,
      });
      st.memories.push(memory); st.pending = null;
      box.innerHTML = `<p>Saved. <a href="#" id="see-mem">Open in journal →</a></p><p class="hint">${trace.map((t) => `${t.step} ${(t.ms / 1000).toFixed(1)}s`).join(' · ')}</p>`;
      $('#see-mem').onclick = (e) => { e.preventDefault(); st.selMemory = memory.id; showTab('journal'); };
      toast('New journal entry ready');
    } catch (e) { toast(`⚠ ${e.message}`, 6000); renderPending(extras); }
  };
  box.append(voiceInput({ placeholder: 'Your voice note (transcript)…', submitLabel: 'Save moment', allowEmpty: true, onSubmit: submit,
    extra: { label: 'Discard', onClick: () => { st.pending = null; hideCue(); box.innerHTML = '<p class="hint">Discarded.</p>'; } } }));
}

// ================= Journal: memories (r28*) + Process 6 =================
function renderJournal() {
  const list = $('#memory-list'); list.innerHTML = `<h3 style="margin-top:0">${st.memories.length} memories</h3>`;
  if (!st.memories.length) list.append(el('<p class="hint">Capture a moment to start.</p>'));
  [...st.memories].reverse().forEach((m) => {
    const it = el(`<div class="item ${st.selMemory === m.id ? 'on' : ''}"><img src="/media/${m.photo}"><div><div class="t">${esc(m.moment.photoCaption)}</div><div class="d">${fmtDate(m.moment.time)}</div></div></div>`);
    it.onclick = () => { st.selMemory = m.id; renderJournal(); };
    list.append(it);
  });
  renderMemoryDetail();
}
function renderMemoryDetail() {
  const box = $('#memory-detail');
  const m = st.memories.find((x) => x.id === st.selMemory);
  if (!m) { box.innerHTML = '<p class="hint">Select a memory.</p>'; return; }
  const mo = m.moment;
  box.innerHTML = `
    <img class="photo-lg" src="/media/${m.photo}">
    <p class="hint">${fmtDate(mo.time)} · ${mo.trigger?.decision === 'manual' ? 'manual capture' : `auto: ${esc(mo.trigger?.triggerLabel)}`} · sound: ${esc(mo.soundLabel)}</p>
    <p><i>${esc(mo.photoCaption)}</i></p>
    <div class="chips">${mo.contextTags.map((t) => `<span class="chip"><small>${esc(t.type)}</small>${esc(t.value)}</span>`).join('')}</div>
    ${m.voiceNote ? `<h3>Voice note</h3><audio controls src="/media/${m.voiceNote}"></audio>` : ''}
    ${mo.voiceTranscript ? `<div class="box">${esc(mo.voiceTranscript)}</div>` : ''}
    ${m.ambientAudio ? `<h3>Ambient sound</h3><audio controls src="/media/${m.ambientAudio}"></audio>` : ''}
    <h3>Entry</h3><div class="entry">${esc(m.entry)}</div>
    <div id="fu"></div>
    ${m.conversation.length ? `<h3>Conversation</h3><div class="convo">${m.conversation.map((c) => `<div><b>Q:</b> ${esc(c.question)}</div><div><b>A:</b> ${esc(c.answer)}</div>`).join('')}</div>` : ''}
    <h3>Versions</h3><ol class="versions">${m.versions.map((v, i) => `<li>${new Date(v.at).toLocaleString()} · ${esc(v.reason)} ${v.entry === m.entry ? '<b>(current)</b>' : `<a href="#" data-v="${i}">restore</a>`}</li>`).join('')}</ol>
    <div class="row"><button id="del-mem">Delete memory</button></div>`;
  box.querySelectorAll('[data-v]').forEach((a) => (a.onclick = async (e) => {
    e.preventDefault();
    const { memory } = await api('POST', `/api/memories/${m.id}/revert`, { index: +a.dataset.v });
    Object.assign(m, memory); renderMemoryDetail();
  }));
  $('#del-mem', box).onclick = async () => {
    if (!confirm('Delete this memory?')) return;
    await api('DELETE', `/api/memories/${m.id}`); st.memories = st.memories.filter((x) => x.id !== m.id); st.selMemory = null; renderJournal();
  };
  const fu = $('#fu', box);
  if (m.followUp) {
    // r36 -> human specify r37 -> model_4 -> model_6 modify -> tool_1 modify (loop)
    fu.append(el(`<div class="followup"><q>${esc(m.followUp)}</q></div>`));
    $('.followup', fu).append(voiceInput({ placeholder: 'Your answer…', submitLabel: 'Answer', onSubmit: async ({ audio, transcript }) => {
      const area = el(`<div>${loading('Revising the entry…')}</div>`); fu.append(area);
      try {
        const { memory } = await api('POST', `/api/p6/memories/${m.id}/reply`, { replyAudio: audio, transcriptHint: transcript });
        Object.assign(m, memory); renderMemoryDetail(); toast('Entry updated');
      } catch (e) { area.remove(); toast(`⚠ ${e.message}`, 6000); }
    } }));
  } else fu.append(el('<p class="hint">No open question. The entry is complete.</p>'));
}

// ================= Stories: Process 7, 8, 9 =================
$('#find-themes').onclick = () => busy($('#themes'), 'Reading your memories for themes…', async () => {
  const { themes } = await api('POST', '/api/p7/themes');
  st.themes = themes; st.pickedThemes = new Set(); renderThemes();
});
function renderThemes() {
  const box = $('#themes'); box.innerHTML = '';
  if (!st.themes.length) return;
  box.append(el('<h3>Themes — pick one or more</h3>'));
  for (const t of st.themes) {
    const o = el(`<label class="option ${st.pickedThemes.has(t.id) ? 'on' : ''}"><b>${esc(t.title)}</b>${esc(t.description)} <span class="hint">(${t.memoryIds.length} memories)</span></label>`);
    o.onclick = () => { st.pickedThemes.has(t.id) ? st.pickedThemes.delete(t.id) : st.pickedThemes.add(t.id); renderThemes(); };
    box.append(o);
  }
  const go = el(`<div class="row"><button class="primary">Write story (${st.pickedThemes.size})</button></div>`);
  $('button', go).disabled = !st.pickedThemes.size;
  $('button', go).onclick = () => busy(go, 'Writing your story…', async () => {
    const { story } = await api('POST', '/api/p7/stories', { themes: st.themes.filter((t) => st.pickedThemes.has(t.id)) });
    st.stories.push(story); st.selStory = story.id; st.themes = []; renderStories();
  });
  box.append(go);
}
function renderStories() {
  renderThemes();
  const list = $('#story-list'); list.innerHTML = st.stories.length ? '' : '<p class="hint">No stories yet.</p>';
  [...st.stories].reverse().forEach((s) => {
    const it = el(`<div class="item ${st.selStory === s.id ? 'on' : ''}"><div><div class="t">${esc(s.title)}</div><div class="d">${fmtDate(s.createdAt)} · ${s.themes.map((t) => esc(t.title)).join(', ')}</div></div></div>`);
    it.onclick = () => { st.selStory = s.id; renderStories(); };
    list.append(it);
  });
  const box = $('#story-detail');
  const s = st.stories.find((x) => x.id === st.selStory);
  if (!s) { box.innerHTML = '<p class="hint">Find themes, pick a few, and write a story.</p>'; return; }
  const pageUrl = `/api/p9/stories/${s.id}/page`;
  box.innerHTML = `<div class="row"><h2 style="flex:1;margin:0">${esc(s.title)}</h2>
      <a href="${pageUrl}" target="_blank"><button>Open page</button></a><a href="${pageUrl}?download=1"><button>Download</button></a><button id="del-story">Delete</button></div>
    <iframe class="storypage" src="${pageUrl}?v=${s.versions.length}"></iframe>
    <h3>Edit by voice</h3><div id="edit-voice"></div>
    <h3>Versions</h3><ol class="versions">${s.versions.map((v) => `<li>${new Date(v.at).toLocaleString()} · ${esc(v.reason)}</li>`).join('')}</ol>`;
  $('#del-story', box).onclick = async () => { await api('DELETE', `/api/stories/${s.id}`); st.stories = st.stories.filter((x) => x.id !== s.id); st.selStory = null; renderStories(); };
  // Process 8: r42 -> model_4 -> r43 -> model_6 modify -> r41
  $('#edit-voice', box).append(voiceInput({ placeholder: 'e.g. "Make the ending more hopeful and mention the rain."', submitLabel: 'Apply edit', onSubmit: async ({ audio, transcript }) => {
    const area = el(`<div>${loading('Editing the story…')}</div>`); $('#edit-voice', box).append(area);
    try {
      const { story } = await api('POST', `/api/p8/stories/${s.id}/edit`, { editAudio: audio, transcriptHint: transcript });
      Object.assign(s, story); renderStories(); toast('Story updated');
    } catch (e) { area.remove(); toast(`⚠ ${e.message}`, 6000); }
  } }));
}

// ---------------- tabs ----------------
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
  if (name === 'journal') renderJournal();
  if (name === 'stories') renderStories();
}
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

// ---------------- boot ----------------
await refresh();
$('#interval').value = st.profile.settings.intervalSec;
renderP1(); renderP2(); renderPlaces();
