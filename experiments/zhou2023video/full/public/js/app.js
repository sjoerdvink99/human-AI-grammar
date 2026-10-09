import { sampleFrames } from './frames.js';
import { renderAugmented, jointLabel } from './render.js';

let CFG = null; // { actions, steps, features }
const $ = (sel, root = document) => root.querySelector(sel);

// ------------------------------------------------------------------ utils
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}
async function api(url, { method = 'GET', body, raw } = {}) {
  const res = await fetch(url, {
    method,
    headers: raw ? { 'Content-Type': raw.type || 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {},
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}
const actionLabel = (a) => CFG.actions[a]?.label || a;
const grades = (a) => Array.from({ length: CFG.actions[a].maxGrade + 1 }, (_, i) => i);
const actionSelect = (value, onchange) => h('select', { onchange },
  Object.entries(CFG.actions).map(([id, a]) => h('option', { value: id, selected: id === value }, a.label)));
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Sample frames in the browser, register the video, then upload the file itself. */
async function uploadVideo(file, meta, onStatus = () => {}) {
  onStatus(`Sampling frames from ${file.name}…`);
  const sampled = await sampleFrames(file);
  onStatus(`Uploading ${file.name}…`);
  const video = await api('/api/videos', { method: 'POST', body: { ...meta, name: meta.name || file.name, mime: file.type, ...sampled } });
  await api(`/api/videos/${video.id}/file`, { method: 'PUT', raw: file });
  return video;
}

// ------------------------------------------------------------------ tabs
function showTab(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  localStorage.setItem('tab', name);
  if (name === 'exemplars') Exemplars.render(); else Assess.render();
}

// ================================================================== Process 1
// (training_videos)* -> [human_1 select] -> (exemplar_videos)*
const Exemplars = {
  filter: { action: '', grade: null, onlyExemplars: false },
  async render() {
    const root = $('#tab-exemplars');
    const videos = await api('/api/videos?kind=training');
    root.replaceChildren(
      h('div', { class: 'grid2' },
        h('div', {}, this.uploadPanel(), this.coveragePanel(videos)),
        this.galleryPanel(videos)));
  },

  uploadPanel() {
    let action = this.filter.action || Object.keys(CFG.actions)[0];
    const gradeSel = h('select');
    const fillGrades = () => gradeSel.replaceChildren(...grades(action).map((g) => h('option', { value: g }, `${g} — ${CFG.actions[action].criteria[g]}`)));
    fillGrades();
    const files = h('input', { type: 'file', accept: 'video/*', multiple: true });
    const status = h('div', { class: 'muted' });
    const btn = h('button', {
      class: 'primary',
      onclick: async () => {
        if (!files.files.length) return toast('Choose one or more video files');
        btn.disabled = true;
        try {
          for (const f of files.files) await uploadVideo(f, { kind: 'training', action, grade: Number(gradeSel.value) }, (s) => { status.textContent = s; });
          toast('Added to the training dataset');
          this.render();
        } catch (e) { status.textContent = e.message; status.className = 'err'; } finally { btn.disabled = false; }
      },
    }, 'Add to training dataset');
    return h('div', { class: 'panel' },
      h('h2', {}, 'Training dataset'),
      h('p', { class: 'muted' }, 'Recorded patient videos with known grades. Add videos here, then choose representative ones as reference exemplars for the assessment model.'),
      h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
        h('label', {}, 'Video file(s)', files),
        h('label', {}, 'CMAS action', actionSelect(action, (e) => { action = e.target.value; fillGrades(); })),
        h('label', {}, 'Known grade', gradeSel),
        btn, status));
  },

  coveragePanel(videos) {
    const maxCols = Math.max(...Object.values(CFG.actions).map((a) => a.maxGrade)) + 1;
    const rows = Object.entries(CFG.actions).map(([id, a]) => h('tr', {},
      h('th', { class: 'act' }, a.label),
      Array.from({ length: maxCols }, (_, g) => {
        if (g > a.maxGrade) return h('td', { class: 'muted' }, '');
        const all = videos.filter((v) => v.action === id && v.grade === g);
        const ex = all.filter((v) => v.exemplar).length;
        return h('td', {
          class: `cell ${ex ? 'has' : 'none'}`,
          title: `${ex} exemplar(s) of ${all.length} training video(s)`,
          onclick: () => { this.filter.action = id; this.filter.grade = g; this.render(); },
        }, `${ex}/${all.length}`);
      })));
    return h('div', { class: 'panel' },
      h('h2', {}, 'Exemplar coverage'),
      h('p', { class: 'muted' }, 'Exemplars / training videos for each action and grade. The assessment model can only compare against grades that have an exemplar.'),
      h('table', { class: 'matrix' },
        h('tr', {}, h('th', {}, 'Action \\ grade'), Array.from({ length: maxCols }, (_, g) => h('th', {}, g))),
        rows));
  },

  galleryPanel(videos) {
    const f = this.filter;
    const shown = videos.filter((v) => (!f.action || v.action === f.action) && (f.grade == null || v.grade === f.grade) && (!f.onlyExemplars || v.exemplar));
    const filterBar = h('div', { class: 'row', style: 'margin-bottom:10px' },
      h('label', {}, 'Action', h('select', { onchange: (e) => { f.action = e.target.value; f.grade = null; this.render(); } },
        h('option', { value: '' }, 'All actions'),
        Object.entries(CFG.actions).map(([id, a]) => h('option', { value: id, selected: id === f.action }, a.label)))),
      f.grade != null ? h('span', { class: 'chip' }, `grade ${f.grade} `, h('button', { class: 'small', onclick: () => { f.grade = null; this.render(); } }, '×')) : null,
      h('label', { style: 'flex-direction:row;align-items:center;gap:4px' },
        h('input', { type: 'checkbox', checked: f.onlyExemplars, onchange: (e) => { f.onlyExemplars = e.target.checked; this.render(); } }), 'only exemplars'),
      h('span', { class: 'muted' }, `${shown.length} video(s)`));
    return h('div', { class: 'panel' },
      h('h2', {}, 'Select reference exemplars'),
      filterBar,
      shown.length ? h('div', { class: 'gallery' }, shown.map((v) => this.card(v)))
        : h('p', { class: 'muted' }, 'No training videos match. Add some on the left.'));
  },

  card(v) {
    const update = async (patch) => {
      try { await api(`/api/videos/${v.id}`, { method: 'PATCH', body: patch }); this.render(); } catch (e) { toast(e.message); }
    };
    return h('div', { class: `card ${v.exemplar ? 'exemplar' : ''}` },
      v.file ? h('video', { src: `/api/videos/${v.id}/file`, poster: `/api/videos/${v.id}/frames/0`, controls: true, preload: 'none', muted: true })
        : h('img', { src: `/api/videos/${v.id}/frames/0`, style: 'width:100%' }),
      h('div', { class: 'body' },
        h('div', { class: 'name', title: v.name }, v.name),
        h('div', { class: 'muted' }, actionLabel(v.action)),
        h('div', { class: 'row' },
          h('label', { style: 'flex-direction:row;align-items:center;gap:4px' }, 'Grade',
            h('select', { onchange: (e) => update({ grade: Number(e.target.value) }) },
              grades(v.action).map((g) => h('option', { value: g, selected: g === v.grade }, g)))),
          h('button', { class: `star ${v.exemplar ? 'on' : ''}`, onclick: () => update({ exemplar: !v.exemplar }) },
            v.exemplar ? '★ Exemplar' : '☆ Use as exemplar'),
          h('button', { class: 'small', title: 'Delete', onclick: async () => { if (confirm(`Delete ${v.name}?`)) { await api(`/api/videos/${v.id}`, { method: 'DELETE' }); this.render(); } } }, '🗑'))));
  },
};

// ================================================================== Process 2
const Assess = {
  selected: null,
  lastSig: '',
  pollTimer: null,
  stopRender: null,

  async render() {
    const root = $('#tab-assess');
    const runs = await api('/api/runs');
    if (!this.selected && runs.length) this.selected = runs[0].id;
    root.replaceChildren(h('div', { class: 'grid2' },
      h('div', {}, this.newPanel(), this.runsPanel(runs)),
      h('div', { id: 'run-detail' })));
    this.lastSig = '';
    this.refreshDetail();
  },

  newPanel() {
    let action = localStorage.getItem('action') || Object.keys(CFG.actions)[0];
    let recorded = null;
    const info = h('div', { class: 'muted' });
    const updateInfo = async () => {
      const ex = (await api(`/api/videos?kind=training&action=${action}`)).filter((v) => v.exemplar);
      const covered = [...new Set(ex.map((v) => v.grade))].sort();
      info.className = ex.length ? 'muted' : 'warn';
      info.textContent = ex.length ? `${ex.length} reference exemplar(s), grades ${covered.join(', ')}` : 'No exemplars for this action yet — select some in tab 1.';
    };
    updateInfo();
    const file = h('input', { type: 'file', accept: 'video/*', onchange: () => { recorded = null; } });
    const clinician = h('input', { value: localStorage.getItem('clinician') || '', placeholder: 'Clinician name' });
    const status = h('div', { class: 'muted' });
    const btn = h('button', {
      class: 'primary',
      onclick: async () => {
        const f = recorded || file.files[0];
        if (!f) return toast('Upload or record the patient video first');
        btn.disabled = true;
        localStorage.setItem('clinician', clinician.value);
        try {
          const video = await uploadVideo(f, { kind: 'patient', action }, (s) => { status.textContent = s; });
          status.textContent = 'Starting assessment…';
          const run = await api('/api/runs', { method: 'POST', body: { patient_video: video.id, cmas_action: action, clinician: clinician.value } });
          this.selected = run.id;
          status.textContent = '';
          this.render();
        } catch (e) { status.textContent = e.message; status.className = 'err'; } finally { btn.disabled = false; }
      },
    }, 'Assess recorded action');
    return h('div', { class: 'panel' },
      h('h2', {}, 'New assessment'),
      h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
        h('label', {}, 'CMAS action being performed', actionSelect(action, (e) => { action = e.target.value; localStorage.setItem('action', action); updateInfo(); })),
        info,
        h('label', {}, 'Patient video', file),
        this.recorder((blob) => { recorded = blob; file.value = ''; status.textContent = `Recorded ${(blob.size / 1e6).toFixed(1)} MB clip ready.`; }),
        h('label', {}, 'Clinician', clinician),
        btn, status));
  },

  /** Optional in-browser recording of the patient's action with a camera. */
  recorder(onDone) {
    const wrap = h('div');
    let stream = null; let rec = null; let chunks = [];
    const preview = h('video', { muted: true, autoplay: true, playsInline: true, style: 'width:100%;display:none;border-radius:6px;background:#000' });
    const btn = h('button', {
      onclick: async () => {
        if (!stream) {
          try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e) { return toast(`Camera unavailable: ${e.message}`); }
          preview.srcObject = stream; preview.style.display = 'block';
          rec = new MediaRecorder(stream); chunks = [];
          rec.ondataavailable = (e) => chunks.push(e.data);
          rec.onstop = () => {
            const type = rec.mimeType || 'video/webm';
            onDone(new File(chunks, `recording-${new Date().toISOString().slice(0, 19)}.webm`, { type }));
            stream.getTracks().forEach((t) => t.stop()); stream = null; preview.style.display = 'none';
            btn.textContent = '● Record with camera';
          };
          rec.start(); btn.textContent = '■ Stop recording';
        } else rec.stop();
      },
    }, '● Record with camera');
    wrap.append(btn, preview);
    return wrap;
  },

  runsPanel(runs) {
    return h('div', { class: 'panel' },
      h('h2', {}, 'Assessments'),
      runs.length ? h('ul', { class: 'runs' }, runs.map((r) => h('li', {
        class: r.id === this.selected ? 'sel' : '',
        onclick: () => { this.selected = r.id; this.render(); },
      },
      h('span', {}, h('div', {}, r.video?.name || r.id), h('div', { class: 'muted' }, `${actionLabel(r.input.cmas_action)} · ${new Date(r.createdAt).toLocaleString()}`)),
      h('span', {}, r.state.final_grade ? h('span', { class: 'chip done' }, `final ${r.state.final_grade.grade}`) : h('span', { class: `chip ${r.status === 'review' ? 'waiting' : r.status}` }, r.status)))))
        : h('p', { class: 'muted' }, 'No assessments yet.'));
  },

  async refreshDetail() {
    clearTimeout(this.pollTimer);
    const el = $('#run-detail');
    if (!el) return;
    if (!this.selected) { el.replaceChildren(h('div', { class: 'panel muted' }, 'Upload or record a patient video to start an assessment.')); return; }
    const run = await api(`/api/runs/${this.selected}`);
    const sig = JSON.stringify([run.status, run.steps, run.state.final_grade]);
    if (sig !== this.lastSig) {
      const statusChanged = this.lastStatus && this.lastStatus !== run.status;
      this.lastSig = sig;
      this.lastStatus = run.status;
      if (statusChanged) { this.lastStatus = null; return this.render(); }
      this.stopRender?.();
      el.replaceChildren(this.detail(run));
    }
    if (run.status === 'running' || run.status === 'pending') this.pollTimer = setTimeout(() => this.refreshDetail(), 2000);
  },

  detail(run) {
    const running = run.status === 'running' || run.status === 'pending';
    const steps = h('ul', { class: 'steps' }, run.steps.map((s) => {
      const kind = s.actor.replace(/_\d+$/, '');
      const dur = s.startedAt && s.endedAt ? `${((new Date(s.endedAt) - new Date(s.startedAt)) / 1000).toFixed(0)} s` : '';
      return [
        h('li', {},
          h('span', { class: `actor ${kind}` }, `${s.actor} ${s.op}`),
          h('span', {}, s.label),
          h('span', {}, s.status === 'running' ? h('span', { class: 'chip running' }, h('span', { class: 'spinner' }), ' running') : h('span', { class: `chip ${s.status}` }, s.status), ' ', h('span', { class: 'muted' }, dur)),
          kind !== 'human' ? h('button', {
            class: 'small', disabled: running || s.status === 'pending', title: 'Recompute this step and everything after it',
            onclick: async () => { await api(`/api/runs/${run.id}/rerun`, { method: 'POST', body: { from: s.key } }); this.lastSig = ''; this.refreshDetail(); },
          }, '↻') : h('span')),
        s.error ? h('li', {}, h('span'), h('span', { class: 'e err' }, s.error)) : null,
      ];
    }));
    return h('div', {},
      h('div', { class: 'panel' },
        h('div', { class: 'row', style: 'justify-content:space-between' },
          h('h2', {}, `${run.video?.name || ''} — ${actionLabel(run.input.cmas_action)}`),
          h('span', { class: 'muted' }, `${run.input.exemplar_videos.length} exemplars · ${run.input.clinician || 'no clinician'}`)),
        steps,
        run.status === 'error' ? h('p', { class: 'err' }, `Stopped: ${run.error}. Fix the cause and press ↻ on the failed step.`) : null),
      run.status === 'review' || run.status === 'confirmed' ? this.review(run) : null,
      this.intermediates(run));
  },

  // ------------------------------------------- review: tool_3 compose + human_2 evaluate
  review(run) {
    const s = run.state;
    const action = run.input.cmas_action;
    const video = run.video;
    const src = `/api/videos/${video.id}/file`;
    const orig = h('video', { src, muted: true, playsInline: true, preload: 'auto' });
    const aug = h('video', { src, muted: true, playsInline: true, preload: 'auto' });
    const canvas = h('canvas');
    const layers = { character: true, highlights: true, pose: false, heatmap: false, mask: false, surfaces: false };

    // keep the two scenes in lock-step; the original drives
    const scrub = h('input', { type: 'range', min: 0, max: 1000, value: 0 });
    const time = h('span', { class: 'muted' }, '0:00');
    const play = h('button', { class: 'primary', onclick: () => (orig.paused ? orig.play() : orig.pause()) }, '▶ Play');
    orig.loop = true;
    orig.addEventListener('play', () => { aug.play(); play.textContent = '❚❚ Pause'; });
    orig.addEventListener('pause', () => { aug.pause(); aug.currentTime = orig.currentTime; play.textContent = '▶ Play'; });
    orig.addEventListener('seeked', () => { aug.currentTime = orig.currentTime; });
    orig.addEventListener('ratechange', () => { aug.playbackRate = orig.playbackRate; });
    scrub.addEventListener('input', () => { orig.currentTime = (scrub.value / 1000) * (orig.duration || video.duration); });
    aug.addEventListener('loadedmetadata', () => { canvas.width = aug.videoWidth; canvas.height = aug.videoHeight; });

    let alive = true;
    const ctx = canvas.getContext('2d');
    const loop = () => {
      if (!alive) return;
      const dur = orig.duration || video.duration;
      if (Math.abs(aug.currentTime - orig.currentTime) > 0.25) aug.currentTime = orig.currentTime;
      if (!orig.paused || document.activeElement !== scrub) scrub.value = Math.round((orig.currentTime / dur) * 1000);
      time.textContent = `${fmtTime(orig.currentTime)} / ${fmtTime(dur)}`;
      if (canvas.width) renderAugmented(ctx, { W: canvas.width, H: canvas.height, t: aug.currentTime, duration: video.duration, state: s, layers });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    this.stopRender = () => { alive = false; orig.pause(); };

    const layerToggles = h('div', { class: 'row layers' }, Object.keys(layers).map((k) => h('label', {},
      h('input', { type: 'checkbox', checked: layers[k], onchange: (e) => { layers[k] = e.target.checked; } }),
      { character: 'virtual character', highlights: 'joint highlights', pose: 'patient pose', heatmap: 'feature heatmap', mask: 'patient mask', surfaces: 'scene surfaces' }[k])));

    const left = h('div', { class: 'panel' },
      h('h2', {}, 'Compare original and augmented scenes'),
      h('div', { class: 'scenes' },
        h('div', { class: 'scene' }, h('span', { class: 'tag' }, 'Original'), orig),
        h('div', { class: 'scene' }, h('span', { class: 'tag' }, `Augmented · character at grade ${s.machine_grade.grade}`), aug, canvas)),
      h('div', { class: 'controls' }, play, scrub, time,
        h('select', { onchange: (e) => { orig.playbackRate = Number(e.target.value); } },
          [0.25, 0.5, 1].map((r) => h('option', { value: r, selected: r === 1 }, `${r}×`)))),
      layerToggles,
      this.highlightList(s));

    return h('div', { class: 'review' }, left, h('div', {}, this.machinePanel(run), this.finalPanel(run, action)));
  },

  highlightList(s) {
    const sum = s.joint_highlights?.summary || [];
    return h('div', {},
      h('h3', {}, 'Important joint differences vs. the grade-' + s.machine_grade.grade + ' character'),
      sum.length ? h('ul', { class: 'hl' }, sum.map((x) => h('li', {}, h('b', {}, jointLabel(x.joint)), ` — mean angle difference ${x.meanDiff}°`)))
        : h('p', { class: 'muted' }, 'No joint differences computed.'),
      h('p', { class: 'muted' }, `Character placed on the ${s.ar_placement.side} of the patient${s.ar_placement.mirror ? ' (mirrored to match facing direction)' : ''}.`));
  },

  machinePanel(run) {
    const mg = run.state.machine_grade;
    const action = run.input.cmas_action;
    const exById = Object.fromEntries((run.state.exemplar_features || []).map((e) => [e.videoId, e]));
    return h('div', { class: 'panel' },
      h('h3', { style: 'margin-top:0' }, 'Machine score (model_2)'),
      h('div', { class: 'row' }, h('span', { class: 'grade-big' }, mg.grade), h('span', {}, CFG.actions[action].criteria[mg.grade])),
      h('div', { class: 'bars', style: 'margin-top:8px' }, grades(action).map((g) => h('div', { class: 'bar' },
        h('span', {}, `grade ${g}`),
        h('span', { class: 'track' }, h('span', { class: 'fill', style: `width:${(mg.grade_probabilities[g] || 0) * 100}%;${g === mg.grade ? '' : 'opacity:.45'}` })),
        h('span', {}, `${Math.round((mg.grade_probabilities[g] || 0) * 100)}%`)))),
      h('p', {}, mg.rationale),
      mg.nearest_exemplars.length ? h('div', {}, h('div', { class: 'muted' }, 'Most similar exemplars'),
        h('div', { class: 'thumbs' }, mg.nearest_exemplars.map((id) => h('a', { href: `/api/videos/${id}/file`, target: '_blank', title: `${exById[id]?.name || id} · grade ${exById[id]?.grade}` },
          h('img', { src: `/api/videos/${id}/frames/0` }))))) : null);
  },

  finalPanel(run, action) {
    const mg = run.state.machine_grade;
    const fg = run.state.final_grade;
    let chosen = fg ? fg.grade : null;
    const btns = grades(action).map((g) => h('button', {
      class: g === chosen ? 'sel' : '',
      onclick: () => { chosen = g; btns.forEach((b, i) => b.classList.toggle('sel', i === g)); confirmBtn.disabled = false; },
    }, h('b', {}, g), h('span', {}, CFG.actions[action].criteria[g]), g === mg.grade ? h('span', { class: 'mtag' }, 'machine') : h('span')));
    const note = h('textarea', { rows: 2, placeholder: 'Observations (optional)' }, fg?.note || '');
    const confirmBtn = h('button', {
      class: 'primary', disabled: chosen == null,
      onclick: async () => {
        try {
          await api('/api/assessments', { method: 'POST', body: { runId: run.id, grade: chosen, note: note.value, clinician: run.input.clinician } });
          toast(`Final grade ${chosen} recorded`);
          this.render();
        } catch (e) { toast(e.message); }
      },
    }, fg ? 'Update final grade' : 'Confirm final grade');
    return h('div', { class: 'panel' },
      h('h3', { style: 'margin-top:0' }, 'Clinician final grade (human_2)'),
      fg ? h('p', {}, h('span', { class: 'chip done' }, `Recorded: grade ${fg.grade}`), ' ',
        h('span', { class: 'muted' }, `${fg.agreesWithMachine ? 'agrees with' : 'overrides'} machine grade ${fg.machineGrade} · ${new Date(fg.confirmedAt).toLocaleString()}`)) : null,
      h('div', { class: 'gradebtns' }, btns),
      h('label', { style: 'margin-top:8px' }, 'Note', note),
      h('div', { style: 'margin-top:8px' }, confirmBtn));
  },

  // ------------------------------------------- intermediate representations
  intermediates(run) {
    const s = run.state;
    const parts = [];
    if (s.patient_features) {
      const sameGrade = (s.exemplar_features || []).filter((e) => e.grade === s.machine_grade?.grade);
      const mean = (n) => (sameGrade.length ? sameGrade.reduce((a, e) => a + e.features[n], 0) / sameGrade.length : null);
      parts.push(h('details', { open: true }, h('summary', {}, 'patient_features vs. exemplar_features (model_1)'),
        h('p', { class: 'muted' }, s.patient_features.observations),
        h('div', { class: 'bars' }, CFG.features.map((n) => {
          const m = mean(n);
          return h('div', { class: 'bar' }, h('span', {}, n.replaceAll('_', ' ')),
            h('span', { class: 'track' }, h('span', { class: 'fill', style: `width:${s.patient_features.features[n] * 100}%` }),
              m != null ? h('span', { class: 'ref', style: `left:${m * 100}%`, title: `mean of grade-${s.machine_grade.grade} exemplars` }) : null),
            h('span', {}, s.patient_features.features[n].toFixed(2)));
        })),
        h('p', { class: 'muted' }, 'Bar = patient. Dark tick = mean of exemplars with the predicted grade.'),
        h('table', { class: 'matrix' }, h('tr', {}, h('th', {}, 'exemplar'), h('th', {}, 'grade'), CFG.features.map((n) => h('th', { style: 'font-size:11px;font-weight:500' }, n.replaceAll('_', ' ')))),
          (s.exemplar_features || []).map((e) => h('tr', {}, h('td', {}, e.name), h('td', {}, e.grade), CFG.features.map((n) => h('td', {}, e.features[n].toFixed(2))))))));
    }
    const rawKeys = ['virtual_motion', 'feature_heatmap', 'patient_mask', 'scene_surfaces', 'patient_pose', 'ar_placement', 'joint_highlights'];
    for (const k of rawKeys) if (s[k]) parts.push(h('details', {}, h('summary', {}, k), h('pre', { class: 'json' }, JSON.stringify(k === 'virtual_motion' ? { ...s[k], path: `${s[k].path.length} key poses` } : s[k], null, 1))));
    return parts.length ? h('div', { class: 'panel' }, h('h2', {}, 'Intermediate representations'), parts) : null;
  },
};

// ------------------------------------------------------------------ boot
CFG = await api('/api/config');
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
showTab(localStorage.getItem('tab') || 'exemplars');
