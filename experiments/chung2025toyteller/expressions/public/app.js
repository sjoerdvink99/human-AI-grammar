// Application state and process orchestration. Each process of the design is one function below
// (process1_expandSetting … process11_play); each step calls one server step or a UI interaction.
import { MotionEditor } from './puppet.js';
import { asScene, castInfo, miniViewer, playback } from './viewer.js';
import { validateTrack, validateScene } from './shared/motion.js';
import { AXIS_NAMES } from './shared/actions.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 9);

// ------------------------------------------------------------------ state
const DEFAULT_SETTING = {
  title: 'The Lantern Market', location: 'a night market on a floating bridge', era: 'timeless fairy tale', mood: 'playful, slightly mysterious', premise: 'A street performer and a lantern seller keep running into each other.',
  characters: [
    { id: 'A', name: 'Mira', description: 'a nimble street acrobat', personality: 'bold, impulsive, warm', color: '#d9603b' },
    { id: 'B', name: 'Tobin', description: 'an old lantern seller', personality: 'cautious, gentle, easily startled', color: '#3b7dd9' },
  ],
};
const fresh = () => ({ settings: [structuredClone(DEFAULT_SETTING)], settingIndex: 0, proposal: null, portraits: [], fidelity: 0.5, beats: [] });
let state = load() || fresh();
let busy = false;
let stage = { mode: 'perform', target: null }; // perform | edit | play
let stopPlayback = null;

function load() { try { return JSON.parse(localStorage.getItem('systemx')); } catch { return null; } }
function save() { localStorage.setItem('systemx', JSON.stringify(state)); }
const setting = () => state.settings[state.settingIndex];
const cast = () => castInfo(setting(), state.portraits);
const beat = (id) => state.beats.find((b) => b.id === id);
const charName = (id) => setting().characters.find((c) => c.id === id)?.name || id;

async function api(step, body) {
  const res = await fetch(`/api/step/${step}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

// ------------------------------------------------------------------ pipeline runner (shows every step)
async function runProcess(title, steps) {
  if (busy) return false;
  busy = true; updateBusy();
  const el = $('#pipeline');
  el.innerHTML = `<h3>${esc(title)}</h3><ol class="steps">${steps.map((s, i) => `<li id="step-${i}" class="pending"><span class="actor">${esc(s.actor)}</span> ${esc(s.label)}<div class="out"></div></li>`).join('')}</ol>`;
  const ctx = {};
  try {
    for (let i = 0; i < steps.length; i++) {
      const li = $(`#step-${i}`); li.className = 'running';
      const t0 = performance.now();
      await steps[i].run(ctx);
      li.className = 'done';
      li.querySelector('.out').innerHTML = (steps[i].show?.(ctx) || '') + `<span class="ms">${((performance.now() - t0) / 1000).toFixed(1)} s</span>`;
    }
    return ctx;
  } catch (e) {
    const li = el.querySelector('.running');
    if (li) { li.className = 'error'; li.querySelector('.out').textContent = e.message; }
    return false;
  } finally { busy = false; updateBusy(); save(); }
}
function updateBusy() { document.body.classList.toggle('busy', busy); document.querySelectorAll('button[data-model]').forEach((b) => (b.disabled = busy)); }

// ------------------------------------------------------------------ small views of representations
const bars = (pairs, max = 1) => `<div class="bars">${pairs.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><i style="width:${Math.max(0, Math.min(1, v / max)) * 100}%"></i><b>${Number(v).toFixed(2)}</b></div>`).join('')}</div>`;
const embBars = (e) => bars(AXIS_NAMES.map((n, i) => [n, e[i]]));
const chip = (id) => `<span class="chip" style="background:${esc(cast()[id]?.color || '#888')}">${esc(charName(id))}</span>`;
const softBars = (sp) => bars(sp.terms.map((t, i) => [t, sp.actionWeights[i]]).sort((a, b) => b[1] - a[1]).slice(0, 5)) + `<div class="small">character one-hot [A, B] = [${sp.characterWeights.join(', ')}]</div>`;
const pre = (t) => `<details><summary>prompt</summary><pre>${esc(t)}</pre></details>`;

// ================================================================== process 1: setting_1 -> [model_6 expand]~ -> setting_2
async function process1_expandSetting() {
  const ctx = await runProcess('Process 1 · expand setting', [
    { actor: 'model_6', label: 'expand setting', run: async (c) => (c.setting = (await api('expandSetting', { setting: setting() })).setting) },
  ]);
  if (ctx) { state.proposal = ctx.setting; save(); renderSetting(); }
}

// ================================================================== process 2: setting_1 -> [model_7 generate]~ -> portraits_1*
async function process2_portraits() {
  const ctx = await runProcess('Process 2 · generate portraits', [
    { actor: 'model_7', label: 'generate portraits', run: async (c) => (c.portraits = (await api('generatePortraits', { setting: setting() })).portraits),
      show: (c) => `${c.portraits.length} portraits` },
  ]);
  if (ctx) { state.portraits = ctx.portraits; save(); renderSetting(); renderBeats(); }
}

// ================================================================== process 3: perform -> scene_motion_1, then process 4
async function process3_createScene() {
  let userMotion;
  try { userMotion = validateTrack(editor.getTrack('P')); } catch (e) { return alert(`Perform a motion first: ${e.message}. Drag the puppet's joints at several times, or press Record and drag.`); }
  const s = setting();
  const ctx = await runProcess('Process 3 · performance → two-character scene', [
    { actor: 'human', label: 'generate user_motion (puppet performance)', run: async (c) => (c.userMotion = userMotion), show: (c) => `${c.userMotion.keyframes.length} keyframes, ${c.userMotion.duration}s` },
    { actor: 'model_1', label: 'extract action_embedding', run: async (c) => Object.assign(c, await api('extractActionEmbedding', { motion: c.userMotion })), show: (c) => `<em>${esc(c.label)}</em>${embBars(c.embedding)}` },
    { actor: 'model_2', label: 'assign active_character', run: async (c) => Object.assign(c, await api('assignActiveCharacter', { setting: s, motion: c.userMotion, embedding: c.embedding })), show: (c) => `${chip(c.active)} ${esc(c.reason)}` },
    { actor: 'model_3', label: 'generate proactive_motion', run: async (c) => (c.proactive = (await api('generateProactiveMotion', { setting: s, userMotion: c.userMotion, embedding: c.embedding, active: c.active })).motion), show: (c) => `${c.proactive.keyframes.length} keyframes` },
    { actor: 'model_4', label: 'generate reactive_motion', run: async (c) => (c.reactive = (await api('generateReactiveMotion', { setting: s, userMotion: c.userMotion, proactive: c.proactive, active: c.active })).motion), show: (c) => `${c.reactive.keyframes.length} keyframes` },
    { actor: 'tool', label: 'compose scene_motion', run: async (c) => (c.scene = (await api('composeScene', { active: c.active, proactive: c.proactive, reactive: c.reactive, userMotion: c.userMotion, fidelity: state.fidelity })).scene), show: (c) => `${c.scene.duration}s scene` },
  ]);
  if (!ctx) return;
  const b = { id: uid(), kind: 'motion', created: Date.now(), p3: { userMotion: ctx.userMotion, embedding: ctx.embedding, label: ctx.label, active: ctx.active, reason: ctx.reason, proactive: ctx.proactive, reactive: ctx.reactive }, scenes: [ctx.scene], sceneIndex: 0, sentences: [], sentenceIndex: -1 };
  state.beats.push(b); save(); renderBeats();
  await process4_narrate(b.id); // process 4 continues from process 3
}

// ================================================================== process 4: setting + scene_motion -> motion_sentence (narration)
// process 10 is the same chain after the human discards the sentence, built without the setting.
async function narrationChain(b, { withSetting, title }) {
  const scene = b.scenes[b.sceneIndex];
  const s = withSetting ? setting() : undefined;
  return runProcess(title, [
    { actor: 'model_1', label: 'extract action_embedding', run: async (c) => Object.assign(c, await api('extractActionEmbedding', { motion: scene })), show: (c) => `<em>${esc(c.label)}</em>${embBars(c.embedding)}` },
    { actor: 'model_2', label: 'assign active_character', run: async (c) => Object.assign(c, await api('assignActiveCharacter', { setting: s, motion: scene, embedding: c.embedding })), show: (c) => `${chip(c.active)} ${esc(c.reason)}` },
    { actor: 'tool', label: 'translate → soft_prompt', run: async (c) => (c.softPrompt = (await api('toSoftPrompt', { embedding: c.embedding, active: c.active })).softPrompt), show: (c) => softBars(c.softPrompt) },
    { actor: 'tool', label: 'compose narration_prompt', run: async (c) => (c.narrationPrompt = (await api('composeNarrationPrompt', { setting: s, scene, active: c.active, softPrompt: c.softPrompt })).narrationPrompt), show: (c) => pre(c.narrationPrompt) },
    { actor: 'model_6', label: 'generate sentence', run: async (c) => (c.sentence = (await api('narrateScene', { narrationPrompt: c.narrationPrompt })).sentence), show: (c) => `“${esc(c.sentence)}”` },
  ]);
}
async function process4_narrate(id) {
  const b = beat(id);
  const ctx = await narrationChain(b, { withSetting: true, title: 'Process 4 · narrate scene' });
  if (!ctx) return;
  b.p4 = { embedding: ctx.embedding, label: ctx.label, active: ctx.active, reason: ctx.reason, softPrompt: ctx.softPrompt, narrationPrompt: ctx.narrationPrompt, sceneIndex: b.sceneIndex };
  b.sentences.push({ text: ctx.sentence, source: 'narrated', scene: b.sceneIndex });
  b.sentenceIndex = b.sentences.length - 1;
  save(); renderBeats();
}

// ================================================================== process 5: setting + direction -> story_sentence, then process 6
async function process5_writeSentence() {
  const direction = $('#direction').value;
  const s = setting();
  const ctx = await runProcess('Process 5 · write story sentence', [
    { actor: 'tool', label: 'compose sentence_prompt', run: async (c) => (c.sentencePrompt = (await api('composeSentencePrompt', { setting: s, direction })).sentencePrompt), show: (c) => pre(c.sentencePrompt) },
    { actor: 'model_6', label: 'generate story_sentence', run: async (c) => (c.storySentence = (await api('generateStorySentence', { sentencePrompt: c.sentencePrompt })).sentence), show: (c) => `“${esc(c.storySentence)}”` },
  ]);
  if (!ctx) return;
  const b = { id: uid(), kind: 'text', created: Date.now(), direction, sentencePrompt: ctx.sentencePrompt, storySentence: ctx.storySentence, p6: null, p7: null, show: 'generated' };
  state.beats.push(b); $('#direction').value = ''; save(); renderBeats();
  await process6_sentenceToMotion(b.id); // process 6 continues from process 5
}

// ================================================================== process 6: story_sentence -> generated_motion_1
async function process6_sentenceToMotion(id) {
  const b = beat(id), s = setting();
  const ctx = await runProcess('Process 6 · sentence → motion', [
    { actor: 'model_5', label: 'translate → sentence_embedding', run: async (c) => (c.sentenceEmbedding = (await api('embedSentence', { storySentence: b.storySentence })).embedding), show: (c) => embBars(c.sentenceEmbedding) },
    { actor: 'tool', label: 'match → nearest_actions*', run: async (c) => (c.nearest = (await api('matchActions', { embedding: c.sentenceEmbedding })).nearest), show: (c) => bars(c.nearest.map((n) => [n.name, n.similarity])) },
    { actor: 'tool', label: 'compose action_embedding', run: async (c) => (c.embedding = (await api('composeEmbedding', { nearest: c.nearest })).embedding), show: (c) => embBars(c.embedding) },
    { actor: 'model_6', label: 'assign active_character', run: async (c) => Object.assign(c, await api('assignCharacterFromSentence', { setting: s, storySentence: b.storySentence, embedding: c.embedding })), show: (c) => `${chip(c.active)} ${esc(c.reason)}` },
    { actor: 'model_3', label: 'generate proactive_motion', run: async (c) => (c.proactive = (await api('generateProactiveMotion', { setting: s, storySentence: b.storySentence, embedding: c.embedding, active: c.active })).motion), show: (c) => `${c.proactive.keyframes.length} keyframes` },
    { actor: 'model_4', label: 'generate reactive_motion', run: async (c) => (c.reactive = (await api('generateReactiveMotion', { setting: s, storySentence: b.storySentence, proactive: c.proactive, active: c.active })).motion), show: (c) => `${c.reactive.keyframes.length} keyframes` },
    { actor: 'tool', label: 'compose generated_motion', run: async (c) => (c.scene = (await api('composeScene', { active: c.active, proactive: c.proactive, reactive: c.reactive })).scene), show: (c) => `${c.scene.duration}s scene` },
  ]);
  if (!ctx) return;
  b.p6 = { sentenceEmbedding: ctx.sentenceEmbedding, nearest: ctx.nearest, embedding: ctx.embedding, active: ctx.active, reason: ctx.reason, proactive: ctx.proactive, reactive: ctx.reactive, scene: ctx.scene };
  b.show = 'generated'; save(); renderBeats();
}

// ================================================================== process 7: story_sentence + action_embedding_2 + active_character_2 + performance -> combined_motion
function process7_start(id) {
  const b = beat(id);
  editor.newPerformance(Math.min(6, b.p6.scene.duration), cast());
  setStage({ mode: 'perform', target: { kind: 'p7', beatId: id } }); // sets the generated motion as a ghost
}
async function process7_combine(id) {
  const b = beat(id);
  let userMotion;
  try { userMotion = validateTrack(editor.getTrack('P')); } catch (e) { return alert(`Perform the motion first: ${e.message}`); }
  const { embedding, active } = b.p6;
  const ctx = await runProcess('Process 7 · your performance + sentence → combined motion', [
    { actor: 'human', label: 'generate user_motion', run: async (c) => (c.userMotion = userMotion), show: (c) => `${c.userMotion.keyframes.length} keyframes` },
    { actor: 'model_3', label: 'generate proactive_motion', run: async (c) => (c.proactive = (await api('generateProactiveMotion', { storySentence: b.storySentence, userMotion, embedding, active })).motion), show: (c) => `${c.proactive.keyframes.length} keyframes` },
    { actor: 'model_4', label: 'generate reactive_motion', run: async (c) => (c.reactive = (await api('generateReactiveMotion', { storySentence: b.storySentence, userMotion, proactive: c.proactive, active })).motion), show: (c) => `${c.reactive.keyframes.length} keyframes` },
    { actor: 'tool', label: 'compose combined_motion', run: async (c) => (c.scene = (await api('composeScene', { active, proactive: c.proactive, reactive: c.reactive, userMotion, fidelity: state.fidelity })).scene), show: (c) => `${c.scene.duration}s scene` },
  ]);
  if (!ctx) return;
  b.p7 = { userMotion, proactive: ctx.proactive, reactive: ctx.reactive, scene: ctx.scene };
  b.show = 'combined'; save(); renderBeats();
  setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast());
}

// ================================================================== process 8: [human modify] motion_sentence_1 -> motion_sentence_2
function process8_editSentence(id, text) {
  const b = beat(id);
  if (!text.trim() || text.trim() === b.sentences[b.sentenceIndex]?.text) return;
  b.sentences.push({ text: text.trim(), source: 'edited', scene: b.sceneIndex });
  b.sentenceIndex = b.sentences.length - 1; save(); renderBeats();
}

// ================================================================== process 9: [human modify] scene_motion_1 -> scene_motion_2
function process9_startEdit(id) {
  const b = beat(id);
  setStage({ mode: 'edit', target: { beatId: id } });
  editor.load(b.scenes[b.sceneIndex], { editable: ['A', 'B'], cast: cast() });
}
function process9_save(id) {
  const b = beat(id);
  let scene;
  try { scene = validateScene(editor.getScene()); } catch (e) { return alert(e.message); }
  b.scenes.push(scene); b.sceneIndex = b.scenes.length - 1; save(); renderBeats();
  setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast());
}

// ================================================================== process 10: discard sentence -> re-narrate (regenerated_sentence_1)
async function process10_regenerate(id) {
  const b = beat(id);
  const prevIndex = b.sentenceIndex;
  b.sentenceIndex = -1; renderBeats(); // [human modify]: the current sentence is set aside, only the motion remains
  const ctx = await narrationChain(b, { withSetting: false, title: 'Process 10 · discard sentence and re-narrate' });
  if (!ctx) { b.sentenceIndex = prevIndex; renderBeats(); return; }
  b.p10 = { embedding: ctx.embedding, label: ctx.label, active: ctx.active, softPrompt: ctx.softPrompt, narrationPrompt: ctx.narrationPrompt };
  b.sentences.push({ text: ctx.sentence, source: 'regenerated', scene: b.sceneIndex });
  b.sentenceIndex = b.sentences.length - 1; save(); renderBeats();
}

// ================================================================== process 11: [tool execute] scene + sentence -> playback
function process11_play(id) {
  const b = beat(id);
  setStage({ mode: 'play', target: { beatId: id } });
  stopPlayback = playback($('#stage'), b.scenes[b.sceneIndex], b.sentences[b.sentenceIndex]?.text || '', cast(), { speak: $('#speak')?.checked ?? true });
}

// ------------------------------------------------------------------ stage
const editor = new MotionEditor($('#stage'), $('#editor-controls'));
function setStage(s) {
  stopPlayback?.(); stopPlayback = null;
  stage = s; renderStage();
}
function renderStage() {
  const tabs = $('#stage-tabs'), hint = $('#stage-hint'), actions = $('#stage-actions');
  const t = stage.target;
  tabs.innerHTML = `<button class="${stage.mode === 'perform' && !t ? 'on' : ''}" id="tab-perform">🎭 Perform a new scene</button>` +
    (stage.mode === 'edit' ? `<button class="on">✏️ Editing motion</button>` : '') +
    (t?.kind === 'p7' ? `<button class="on">🎭 Performing a sentence</button>` : '') +
    (stage.mode === 'play' ? `<button class="on">▶ Playback</button>` : '');
  $('#tab-perform').onclick = () => { setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast()); };
  $('#editor-controls').style.display = stage.mode === 'play' ? 'none' : '';
  if (stage.mode === 'perform' && !t) {
    hint.innerHTML = `Act out what one character does: drag the joints (green = move the body) at different times on the timeline, or press <b>● Record</b> and drag in real time. The AI decides who is acting, cleans up your motion, and makes the other character react.`;
    actions.innerHTML = `<label title="How much of your raw performance is kept in the final motion">keep my performance <input id="fidelity" type="range" min="0" max="1" step="0.1" value="${state.fidelity}"> </label>
      <button data-model id="create-scene" class="primary" title="process 3 then process 4">Create scene from my performance →</button>`;
    $('#fidelity').oninput = (e) => { state.fidelity = Number(e.target.value); save(); };
    $('#create-scene').onclick = process3_createScene;
  } else if (t?.kind === 'p7') {
    const b = beat(t.beatId);
    hint.innerHTML = `Perform <b>${esc(charName(b.p6.active))}</b>'s part of: “${esc(b.storySentence)}”`;
    editor.ghost = b.p6.scene;
    actions.innerHTML = `<label>keep my performance <input id="fidelity" type="range" min="0" max="1" step="0.1" value="${state.fidelity}"></label>
      <button data-model id="combine" class="primary">Combine with my performance →</button> <button id="cancel">Cancel</button>`;
    $('#fidelity').oninput = (e) => { state.fidelity = Number(e.target.value); save(); };
    $('#combine').onclick = () => process7_combine(t.beatId);
    $('#cancel').onclick = () => { setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast()); };
  } else if (stage.mode === 'edit') {
    hint.innerHTML = `Edit the scene: pick a character, scrub the timeline and drag joints to change keyframes. The sentence is kept as is.`;
    actions.innerHTML = `<button id="save-motion" class="primary">Save as new motion version</button> <button id="cancel">Cancel</button>`;
    $('#save-motion').onclick = () => process9_save(t.beatId);
    $('#cancel').onclick = () => { setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast()); };
  } else if (stage.mode === 'play') {
    hint.innerHTML = '';
    actions.innerHTML = `<label><input type="checkbox" id="speak" checked> read aloud</label> <button id="replay">↻ Replay</button> <button id="close">Back to editor</button>`;
    $('#replay').onclick = () => process11_play(t.beatId);
    $('#close').onclick = () => { setStage({ mode: 'perform', target: null }); editor.newPerformance(3, cast()); };
  }
  if (stage.mode !== 'play') editor.draw();
  updateBusy();
}

// ------------------------------------------------------------------ setting panel
function renderSetting() {
  const s = setting();
  $('#setting-versions').innerHTML = state.settings.length > 1 ? 'versions: ' + state.settings.map((_, i) => `<button class="${i === state.settingIndex ? 'on' : ''}" data-v="${i}">v${i + 1}</button>`).join('') : '';
  $('#setting-versions').querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { state.settingIndex = Number(b.dataset.v); save(); renderSetting(); }));
  const f = (k, label, rows = 1) => `<label>${label}${rows > 1 ? `<textarea data-k="${k}" rows="${rows}">${esc(s[k])}</textarea>` : `<input data-k="${k}" value="${esc(s[k])}">`}</label>`;
  const cf = (i, k, label, rows = 1) => `<label>${label}${rows > 1 ? `<textarea data-c="${i}" data-k="${k}" rows="${rows}">${esc(s.characters[i][k])}</textarea>` : `<input data-c="${i}" data-k="${k}" value="${esc(s.characters[i][k])}">`}</label>`;
  $('#setting-form').innerHTML = f('title', 'Title') + f('location', 'Location') + f('era', 'Era') + f('mood', 'Mood') + f('premise', 'Premise', 3) +
    s.characters.map((c, i) => `<fieldset><legend><input type="color" data-c="${i}" data-k="color" value="${esc(c.color)}"> Character ${c.id}</legend>${cf(i, 'name', 'Name')}${cf(i, 'description', 'Description', 2)}${cf(i, 'personality', 'Personality', 2)}</fieldset>`).join('');
  $('#setting-form').oninput = (e) => {
    const k = e.target.dataset.k; if (!k) return;
    if (e.target.dataset.c !== undefined) s.characters[Number(e.target.dataset.c)][k] = e.target.value; else s[k] = e.target.value;
    save(); if (k === 'color' || k === 'name') { editor.cast = cast(); editor.draw(); }
  };
  const p = state.proposal;
  $('#setting-proposal').innerHTML = p ? `<div class="proposal"><h3>Proposed expansion</h3>
    <dl>${['title', 'location', 'era', 'mood', 'premise'].map((k) => `<dt>${k}</dt><dd>${esc(p[k])}</dd>`).join('')}
    ${p.characters.map((c) => `<dt>${c.id}</dt><dd><b>${esc(c.name)}</b> — ${esc(c.description)}<br><i>${esc(c.personality)}</i></dd>`).join('')}</dl>
    <div class="row"><button id="accept-proposal" class="primary">Accept as new version</button><button data-model id="retry-proposal">↻ Regenerate</button><button id="discard-proposal">Discard</button></div></div>` : '';
  if (p) {
    $('#accept-proposal').onclick = () => { state.settings.push(p); state.settingIndex = state.settings.length - 1; state.proposal = null; save(); renderSetting(); editor.cast = cast(); editor.draw(); };
    $('#discard-proposal').onclick = () => { state.proposal = null; save(); renderSetting(); };
    $('#retry-proposal').onclick = process1_expandSetting;
  }
  $('#portraits').innerHTML = state.portraits.map((pt) => `<figure><img alt="portrait of ${esc(charName(pt.character))}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(pt.svg)}"><figcaption>${esc(charName(pt.character))}</figcaption></figure>`).join('');
  updateBusy();
}

// ------------------------------------------------------------------ story panel
function renderBeats() {
  const el = $('#beats');
  if (!state.beats.length) { el.innerHTML = `<p class="empty">No story yet. Perform a scene on the stage, or write the next sentence above.</p>`; return; }
  el.innerHTML = state.beats.map((b, i) => (b.kind === 'motion' ? motionBeat(b, i) : textBeat(b, i))).join('');
  for (const b of state.beats) {
    const card = el.querySelector(`[data-beat="${b.id}"]`);
    const cv = card.querySelector('canvas.mini');
    if (cv) miniViewer(cv, () => currentBeatScene(beat(b.id)), cast);
    card.querySelectorAll('canvas.mini-track').forEach((c) => miniViewer(c, () => asScene(beat(b.id)?.p3?.userMotion || beat(b.id)?.p7?.userMotion), cast));
    card.querySelectorAll('[data-act]').forEach((btn) => (btn.onclick = () => actions[btn.dataset.act](b.id, btn)));
  }
  updateBusy();
}
function currentBeatScene(b) {
  if (!b) return null;
  if (b.kind === 'motion') return b.scenes[b.sceneIndex];
  return b.show === 'combined' && b.p7 ? b.p7.scene : b.p6?.scene;
}
const actions = {
  narrate: (id) => process4_narrate(id),
  saveSentence: (id, btn) => process8_editSentence(id, btn.closest('.beat').querySelector('textarea').value),
  editMotion: (id) => process9_startEdit(id),
  regenerate: (id) => process10_regenerate(id),
  play: (id) => process11_play(id),
  toMotion: (id) => process6_sentenceToMotion(id),
  perform: (id) => process7_start(id),
  showGenerated: (id) => { beat(id).show = 'generated'; save(); renderBeats(); },
  showCombined: (id) => { beat(id).show = 'combined'; save(); renderBeats(); },
  sceneVersion: (id, btn) => { beat(id).sceneIndex = Number(btn.dataset.i); save(); renderBeats(); },
  sentenceVersion: (id, btn) => { beat(id).sentenceIndex = Number(btn.dataset.i); save(); renderBeats(); },
  remove: (id) => { if (confirm('Remove this beat?')) { state.beats = state.beats.filter((b) => b.id !== id); save(); renderBeats(); } },
};
function motionBeat(b, i) {
  const sent = b.sentences[b.sentenceIndex];
  const vers = (list, cur, act, lab) => list.length > 1 ? `<div class="versions">${lab}: ${list.map((x, j) => `<button data-act="${act}" data-i="${j}" class="${j === cur ? 'on' : ''}" title="${esc(x.source || '')}">${j + 1}</button>`).join('')}</div>` : '';
  return `<article class="beat" data-beat="${b.id}">
    <header><span class="num">${i + 1}</span> performed scene ${chip(b.p3.active)} <em>${esc(b.p3.label)}</em><button class="x" data-act="remove" title="remove">×</button></header>
    <canvas class="mini" width="360" height="170"></canvas>
    ${vers(b.scenes, b.sceneIndex, 'sceneVersion', 'motion versions')}
    ${sent ? `<textarea rows="3" title="process 8 · edit the sentence">${esc(sent.text)}</textarea><div class="small">${esc(sent.source)} sentence</div>`
      : b.sentenceIndex === -1 && b.sentences.length ? `<p class="small">sentence discarded — narrating again…</p>` : `<p class="small">not narrated yet</p>`}
    ${vers(b.sentences, b.sentenceIndex, 'sentenceVersion', 'sentence versions')}
    <div class="row">
      ${sent ? `<button data-act="saveSentence" title="process 8">Save edit</button>` : `<button data-model data-act="narrate" title="process 4">Narrate</button>`}
      <button data-act="editMotion" title="process 9">✏️ Edit motion</button>
      ${b.sentences.length ? `<button data-model data-act="regenerate" title="process 10">↻ Discard & re-narrate</button>` : ''}
      <button data-act="play" title="process 11" class="primary">▶ Play</button>
    </div>
    <details><summary>how it was made</summary>
      <div class="small">your performance</div><canvas class="mini-track" width="240" height="110"></canvas>
      <div class="small">action_embedding (model_1) — ${esc(b.p3.label)}</div>${embBars(b.p3.embedding)}
      <div class="small">active character (model_2): ${chip(b.p3.active)} ${esc(b.p3.reason)}</div>
      ${b.p4 ? `<div class="small">narration soft prompt (tool translate)</div>${softBars(b.p4.softPrompt)}${pre(b.p4.narrationPrompt)}` : ''}
    </details>
  </article>`;
}
function textBeat(b, i) {
  const p6 = b.p6;
  return `<article class="beat text" data-beat="${b.id}">
    <header><span class="num">${i + 1}</span> written sentence ${p6 ? chip(p6.active) : ''}<button class="x" data-act="remove" title="remove">×</button></header>
    <p class="story">“${esc(b.storySentence)}”</p>
    ${b.direction ? `<div class="small">direction: ${esc(b.direction)}</div>` : ''}
    ${p6 ? `<canvas class="mini" width="360" height="170"></canvas>
      ${b.p7 ? `<div class="versions"><button data-act="showGenerated" class="${b.show !== 'combined' ? 'on' : ''}">generated motion</button><button data-act="showCombined" class="${b.show === 'combined' ? 'on' : ''}">with my performance</button></div>` : ''}
      <div class="row"><button data-act="perform" title="process 7">🎭 Perform it myself</button></div>
      <details><summary>how it was made</summary>
        <div class="small">sentence_embedding (model_5)</div>${embBars(p6.sentenceEmbedding)}
        <div class="small">nearest actions (tool match)</div>${bars(p6.nearest.map((n) => [n.name, n.similarity]))}
        <div class="small">action_embedding (tool compose)</div>${embBars(p6.embedding)}
        <div class="small">active character (model_6): ${chip(p6.active)} ${esc(p6.reason)}</div>
        ${b.p7 ? `<div class="small">your performance</div><canvas class="mini-track" width="240" height="110"></canvas>` : ''}
        ${pre(b.sentencePrompt)}
      </details>`
      : `<div class="row"><button data-model data-act="toMotion" class="primary" title="process 6">Turn into motion</button></div>`}
  </article>`;
}

// ------------------------------------------------------------------ wiring
$('#expand-setting').dataset.model = ''; $('#expand-setting').onclick = process1_expandSetting;
$('#gen-portraits').dataset.model = ''; $('#gen-portraits').onclick = process2_portraits;
$('#write-sentence').dataset.model = ''; $('#write-sentence').onclick = process5_writeSentence;
$('#export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  a.download = `${(setting().title || 'story').replace(/\W+/g, '-')}.json`; a.click();
};
$('#import').onchange = async (e) => {
  try { state = JSON.parse(await e.target.files[0].text()); save(); init(); } catch (err) { alert('Could not import: ' + err.message); }
};
$('#reset').onclick = () => { if (confirm('Start a new story? The current one is lost unless exported.')) { state = fresh(); save(); init(); } };

function init() {
  renderSetting(); renderBeats();
  setStage({ mode: 'perform', target: null });
  editor.newPerformance(3, cast());
  $('#pipeline').innerHTML = '<p class="hint">Each AI and tool step of the running process appears here with its output.</p>';
}
init();
