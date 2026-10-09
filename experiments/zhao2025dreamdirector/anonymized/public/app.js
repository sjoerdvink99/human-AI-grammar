// Storynest front end. Identifiers in comments (r1…r23, P1.1…P5.4) trace back to design.json / PLAN.md.
import { composeBook, svgDataUrl, bookToHtml } from './compose.js';

const STORE = 'storynest-v1';
const THEME_EMOJI = { friendship: '🤝', courage: '🦁', kindness: '💛', curiosity: '🔍', sharing: '🍪', family: '🏡', nature: '🌳', feelings: '🌈' };
const REACTION_EMOJI = { love: ['❤️', 'I love it'], funny: ['😂', 'Funny'], exciting: ['🤩', 'Exciting'], scary: ['😱', 'A bit scary'], sleepy: ['😴', 'Sleepy'], again: ['🔁', 'Read it again!'] };

const blank = () => ({
  step: 'start',
  sourceText: '',      // r1
  storySeed: '',       // r2
  elements: [],        // r3*
  pickedElements: [],  // r4*
  themes: [],          // r5*
  hero: '',            // r6
  setting: '',         // r7
  ideas: [],           // r8*
  pickedIdeas: [],     // r9* (indices into ideas)
  direction: '',       // r10
  outline: null,       // r11
  imagePrompts: [],    // r12_1, r12_2, … (all versions kept)
  rounds: [],          // r13* per round: { promptVersion, images: [{svg,alt}|{error}|null], feedback /* r14 */ }
  chosen: null,        // r15 → { round, index }
  story: null,         // r16 { title, paragraphs }
  review: '',          // r17
  reactions: [],       // r19*
  pages: [],           // r20*
  pagePrompts: [],     // r21*
  pageImages: [],      // r22*
  book: null,          // r23
});

let config = { themes: Object.keys(THEME_EMOJI), reactions: Object.keys(REACTION_EMOJI) };
let state = load();
let narration = null; // r18 { url, blob } — audio kept in memory only
let recorder = null;
const busy = {};
const errors = {};

function load() {
  try { return { ...blank(), ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return blank(); }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* quota: keep going in memory */ }
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- downstream invalidation when a generative step is re-run ----------
const resetBook = () => { state.pages = []; state.pagePrompts = []; state.pageImages = []; state.book = null; };
const resetStory = () => { state.story = null; state.review = ''; state.reactions = []; narration = null; resetBook(); };
const resetOutline = () => { state.outline = null; state.imagePrompts = []; state.rounds = []; state.chosen = null; resetStory(); };
const resetIdeas = () => { state.ideas = []; state.pickedIdeas = []; resetOutline(); };
const resetElements = () => { state.elements = []; state.pickedElements = []; resetIdeas(); };

// ---------- API ----------
async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
async function task(key, message, fn) {
  busy[key] = message; delete errors[key]; render();
  try { await fn(); } catch (e) { errors[key] = e.message; }
  delete busy[key]; save(); render();
}

// ---------- shared payload builders (only the representations of the preceding state) ----------
const chosenIdeas = () => state.pickedIdeas.map((i) => state.ideas[i]).filter(Boolean);
const currentRound = () => state.rounds[state.rounds.length - 1];
const currentPrompt = () => state.imagePrompts[state.imagePrompts.length - 1];
const chosenImage = () => (state.chosen ? state.rounds[state.chosen.round]?.images[state.chosen.index] : null);

// ---------- Process 1 ----------
// P1.1 model_1 modify~ r1 → r2, then P1.2 model_1 extract r2 → r3*
function adapt() {
  if (!state.sourceText.trim()) { errors.adapt = 'Write or paste something first.'; return render(); }
  task('adapt', 'Turning it into a story seed…', async () => {
    const { storySeed } = await api('/api/adapt', { sourceText: state.sourceText });
    resetElements();
    state.storySeed = storySeed;
    save(); render();
    await extract();
  });
}
async function extract() {
  busy.extract = 'Finding story pieces…'; delete errors.extract; render();
  try {
    const { elements } = await api('/api/extract', { storySeed: state.storySeed });
    resetElements();
    state.elements = elements;
  } catch (e) { errors.extract = e.message; }
  delete busy.extract; save(); render();
}

// ---------- Process 2 ----------
// P2.1 model_1 generate~ r2+r4*+r5*+r6+r7 → r8*
function getIdeas() {
  const miss = [];
  if (!state.pickedElements.length) miss.push('the child picks at least one story piece');
  if (!state.hero.trim()) miss.push('describe the main character');
  if (!state.setting.trim()) miss.push('describe the setting');
  if (miss.length) { errors.ideas = `Before ideas: ${miss.join(', ')}.`; return render(); }
  state.step = 'ideas';
  task('ideas', 'Dreaming up story ideas…', async () => {
    const { ideas } = await api('/api/ideas', {
      storySeed: state.storySeed, pickedElements: state.pickedElements, themes: state.themes, hero: state.hero, setting: state.setting,
    });
    resetIdeas();
    state.ideas = ideas;
  });
}
// P2.4 outline → P2.5 image prompt → P2.6 images
function makeCover() {
  const miss = [];
  if (!state.pickedIdeas.length) miss.push('the child picks at least one idea');
  if (!state.direction.trim()) miss.push('write a direction for the story');
  if (miss.length) { errors.cover = `Before pictures: ${miss.join(', ')}.`; return render(); }
  state.step = 'pictures';
  task('cover', 'Planning the story…', async () => {
    const outline = await api('/api/outline', { storySeed: state.storySeed, themes: state.themes, pickedIdeas: chosenIdeas(), direction: state.direction });
    resetOutline();
    state.outline = outline;
    busy.cover = 'Writing the picture prompt…'; save(); render();
    const { imagePrompt } = await api('/api/image-prompt', { storySeed: state.storySeed, themes: state.themes, direction: state.direction, outline });
    state.imagePrompts.push(imagePrompt);
    busy.cover = 'Drawing three pictures…'; save(); render();
    await drawRound();
  });
}
// model_2 generate~ r12_n → r13* (a new round; earlier rounds are kept)
async function drawRound() {
  const round = { promptVersion: state.imagePrompts.length, images: [null, null, null], feedback: '' };
  state.rounds.push(round);
  render();
  await Promise.all(round.images.map(async (_, i) => {
    try {
      round.images[i] = await api('/api/illustrate', { imagePrompt: currentPrompt(), variation: i });
    } catch (e) { round.images[i] = { error: e.message }; }
    save(); render();
  }));
}
async function redrawOne(roundIdx, i) {
  const round = state.rounds[roundIdx];
  round.images[i] = null; render();
  try { round.images[i] = await api('/api/illustrate', { imagePrompt: state.imagePrompts[round.promptVersion - 1], variation: i }); }
  catch (e) { round.images[i] = { error: e.message }; }
  save(); render();
}

// ---------- Process 3 ----------
// P3.1 human_1 specify r14; P3.2 model_1 modify~ r12+r13*+r14 → r12_{n+1}; P3.3 model_2 generate~ → r13*
function refineImages() {
  const round = currentRound();
  if (!round.feedback.trim()) { errors.refine = 'Write what should change first.'; return render(); }
  const images = round.images.filter((x) => x && x.svg);
  if (!images.length) { errors.refine = 'There are no pictures to give feedback on yet.'; return render(); }
  task('refine', 'Rewriting the picture prompt…', async () => {
    const { imagePrompt } = await api('/api/revise-prompt', { imagePrompt: currentPrompt(), images, feedback: round.feedback });
    state.imagePrompts.push(imagePrompt);
    state.chosen = null; resetStory();
    busy.refine = 'Drawing new pictures…'; save(); render();
    await drawRound();
  });
}

// ---------- Process 4 ----------
// P4.1 human_2 select r13* → r15 ; P4.2 model_1 generate~ r15+r2+r5*+r10+r11 → r16
function writeStory() {
  const img = chosenImage();
  if (!img || !img.svg) { errors.story = 'The child picks a picture first.'; return render(); }
  state.step = 'story';
  task('story', 'Writing your story…', async () => {
    const story = await api('/api/story', { chosenImage: img, storySeed: state.storySeed, themes: state.themes, direction: state.direction, outline: state.outline });
    resetStory();
    state.story = story;
  });
}
// P4.4 human_1 generate r18 (audio narration)
async function toggleRecording() {
  if (recorder) { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (narration) URL.revokeObjectURL(narration.url);
      narration = { blob, url: URL.createObjectURL(blob) };
      recorder = null; render();
    };
    recorder.start(); delete errors.record; render();
  } catch (e) { errors.record = `Microphone not available: ${e.message}`; render(); }
}

// ---------- Process 5 ----------
// P5.1 decompose r16 → r20*; P5.2 expand r20* → r21*; P5.3 model_2 generate~ r21* → r22*; P5.4 tool compose → r23
function makeBook() {
  if (!state.story) return;
  state.step = 'book';
  task('book', 'Splitting the story into pages…', async () => {
    resetBook();
    const { pages } = await api('/api/pages', { story: state.story });
    state.pages = pages; save(); render();
    busy.book = 'Planning a picture for every page…'; render();
    const { prompts } = await api('/api/page-prompts', { pages });
    state.pagePrompts = prompts;
    state.pageImages = prompts.map(() => null);
    busy.book = 'Drawing the pages…'; save(); render();
    await drawPages(prompts.map((_, i) => i));
  });
}
async function drawPages(indices) {
  const queue = [...indices];
  const worker = async () => {
    while (queue.length) {
      const i = queue.shift();
      state.pageImages[i] = null; render();
      try { state.pageImages[i] = await api('/api/illustrate', { imagePrompt: state.pagePrompts[i], variation: 0 }); }
      catch (e) { state.pageImages[i] = { error: e.message }; }
      save(); render();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  tryCompose();
}
function tryCompose() {
  if (state.pageImages.length && state.pageImages.every((x) => x && x.svg)) {
    state.book = composeBook(state.pages, state.pageImages).pages; // r23
    save(); render();
  }
}
function downloadBook() {
  const html = bookToHtml(state.book);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `${(state.story?.title || 'picture-book').replace(/[^\w-]+/g, '-').toLowerCase()}.html`;
  a.click();
}

// ---------- rendering ----------
const STEPS = [
  ['start', '1 · Start', () => true],
  ['pick', '2 · Pick pieces', () => state.elements.length > 0],
  ['ideas', '3 · Ideas', () => state.ideas.length > 0 || busy.ideas],
  ['pictures', '4 · Pictures', () => state.rounds.length > 0 || busy.cover],
  ['story', '5 · Story', () => !!state.story || busy.story],
  ['book', '6 · Book', () => state.pages.length > 0 || busy.book],
];
const who = (k) => ({ grown: '<span class="who grown">Grown-up</span>', kid: '<span class="who kid">Child</span>', ai: '<span class="who ai">AI</span>' }[k]);
const busyHtml = (k) => (busy[k] ? `<div class="busy"><div class="spinner"></div>${esc(busy[k])}</div>` : '');
const errHtml = (k) => (errors[k] ? `<div class="error">⚠️ ${esc(errors[k])}</div>` : '');
const img = (x, alt = '') => `<img src="${svgDataUrl(x.svg)}" alt="${esc(x.alt || alt)}">`;

function render() {
  document.getElementById('rail').innerHTML = STEPS.map(([id, label, ok], i) => {
    const active = state.step === id;
    const done = STEPS.findIndex((s) => s[0] === state.step) > i;
    return `<button data-go="${id}" class="${active ? 'on' : ''} ${done ? 'done' : ''}" ${ok() ? '' : 'disabled'}>${label}</button>`;
  }).join('');
  const view = { start: viewStart, pick: viewPick, ideas: viewIdeas, pictures: viewPictures, story: viewStory, book: viewBook }[state.step] || viewStart;
  document.getElementById('app').innerHTML = view();
}

function viewStart() {
  return `
  <section class="card">
    <h2>${who('grown')}What should the story grow from?</h2>
    <p class="hint">Paste or write anything: something that happened today, a lesson, a memory, a short tale.</p>
    <textarea data-bind="sourceText" placeholder="e.g. Today Mia found a snail in the garden after the rain and wanted to keep it as a pet…">${esc(state.sourceText)}</textarea>
    <div class="row"><button class="primary" data-act="adapt" ${busy.adapt ? 'disabled' : ''}>Make it a story seed</button></div>
    ${busyHtml('adapt')}${errHtml('adapt')}
  </section>
  ${state.storySeed ? `
  <section class="card">
    <h2>${who('ai')}Story seed</h2>
    <p class="hint">A child-friendly retelling of your text.</p>
    <div class="prose">${esc(state.storySeed)}</div>
    <div class="row">
      <button class="ghost" data-act="adapt" ${busy.adapt ? 'disabled' : ''}>↻ Try another retelling</button>
      ${state.elements.length ? '<button class="primary" data-go="pick">Next: pick story pieces →</button>' : ''}
      ${!state.elements.length && !busy.extract && !busy.adapt ? '<button class="ghost" data-act="extract">Find story pieces</button>' : ''}
    </div>
    ${busyHtml('extract')}${errHtml('extract')}
  </section>` : ''}`;
}

function viewPick() {
  return `
  <section class="card kid">
    <h2>${who('kid')}Which of these should be in the story?</h2>
    <p class="hint">Tap as many as you like.</p>
    <div class="chips">${state.elements.map((e) => `<button class="chip ${state.pickedElements.includes(e) ? 'on' : ''}" data-toggle="pickedElements" data-val="${esc(e)}">${esc(e)}</button>`).join('')}</div>
  </section>
  <section class="card kid">
    <h2>${who('kid')}What should the story be about?</h2>
    <p class="hint">Pick the feelings and ideas the story should carry.</p>
    <div class="chips">${config.themes.map((t) => `<button class="chip ${state.themes.includes(t) ? 'on' : ''}" data-toggle="themes" data-val="${t}"><span class="emo">${THEME_EMOJI[t] || '⭐'}</span>${t}</button>`).join('')}</div>
  </section>
  <section class="card">
    <div class="cols">
      <div>
        <h2>${who('grown')}Main character</h2>
        <p class="hint">Who is the story about? A name and a few words.</p>
        <input type="text" data-bind="hero" value="${esc(state.hero)}" placeholder="e.g. Pip, a shy little snail who loves rain">
      </div>
      <div>
        <h2>${who('grown')}Setting</h2>
        <p class="hint">Where and when does it happen?</p>
        <input type="text" data-bind="setting" value="${esc(state.setting)}" placeholder="e.g. Grandma's garden on a rainy spring morning">
      </div>
    </div>
    <div class="row"><button class="primary" data-act="getIdeas" ${busy.ideas ? 'disabled' : ''}>Get story ideas →</button></div>
    ${errHtml('ideas')}
  </section>`;
}

function viewIdeas() {
  return `
  <section class="card kid">
    <h2>${who('kid')}Which story ideas do you like?</h2>
    <p class="hint">Tap one or more. They will be mixed into one story.</p>
    ${busyHtml('ideas')}${errHtml('ideas')}
    <div class="ideas">${state.ideas.map((x, i) => `
      <button class="idea ${state.pickedIdeas.includes(i) ? 'on' : ''}" data-idea="${i}">
        <h3>${state.pickedIdeas.includes(i) ? '✅ ' : ''}${esc(x.title)}</h3><div>${esc(x.idea)}</div>
      </button>`).join('')}</div>
    ${state.ideas.length ? `<div class="row"><button class="ghost" data-act="getIdeas" ${busy.ideas ? 'disabled' : ''}>↻ New ideas</button></div>` : ''}
  </section>
  ${state.ideas.length ? `
  <section class="card">
    <h2>${who('grown')}Your direction for the story</h2>
    <p class="hint">Tone, length, a lesson to bring in, things to avoid…</p>
    <textarea data-bind="direction" placeholder="e.g. Gentle and funny, good for bedtime. Show that it's OK to be slow. No scary parts.">${esc(state.direction)}</textarea>
    <div class="row"><button class="primary" data-act="makeCover" ${busy.cover ? 'disabled' : ''}>Plan the story & draw the cover →</button></div>
    ${errHtml('cover')}
  </section>` : ''}`;
}

function picSlot(x, roundIdx, i, selectable) {
  if (!x) return '<div class="pic loading"><div class="spinner"></div>&nbsp;drawing…</div>';
  if (x.error) return `<div class="pic loading failed">⚠️ ${esc(x.error).slice(0, 120)}<br><button class="ghost" data-redraw="${roundIdx}:${i}">Try again</button></div>`;
  const on = state.chosen && state.chosen.round === roundIdx && state.chosen.index === i;
  return `<div class="pic ${on ? 'on' : ''}" ${selectable ? `data-choose="${roundIdx}:${i}"` : ''}>${on ? '<span class="badge">Chosen!</span>' : ''}${img(x)}</div>`;
}

function viewPictures() {
  const o = state.outline;
  const r = currentRound();
  const ri = state.rounds.length - 1;
  const earlier = state.rounds.slice(0, -1);
  return `
  ${busyHtml('cover')}${errHtml('cover')}
  ${o ? `
  <section class="card">
    <h2>${who('ai')}Story plan: ${esc(o.title)}</h2>
    <p class="hint"><b>Main character looks like:</b> ${esc(o.heroLook)}</p>
    <ol>${o.outline.map((b) => `<li>${esc(b)}</li>`).join('')}</ol>
    ${currentPrompt() ? `<details><summary>Picture prompt (version ${state.imagePrompts.length})</summary><p class="prose">${esc(currentPrompt())}</p></details>` : ''}
  </section>` : ''}
  ${r ? `
  <section class="card kid">
    <h2>${who('kid')}Which picture should be our cover?</h2>
    <p class="hint">Tap your favourite. Round ${state.rounds.length}.</p>
    <div class="gallery">${r.images.map((x, i) => picSlot(x, ri, i, true)).join('')}</div>
  </section>
  <section class="card">
    <h2>${who('grown')}Not quite right? Say what to change</h2>
    <p class="hint">Your feedback rewrites the picture prompt and draws a new round. Earlier rounds stay below.</p>
    <textarea data-bind-round="feedback" placeholder="e.g. Make the snail's shell orange and give it bigger eyes; less dark background.">${esc(r.feedback)}</textarea>
    <div class="row">
      <button class="ghost" data-act="refineImages" ${busy.refine || r.images.some((x) => !x) ? 'disabled' : ''}>↻ Redraw with my feedback</button>
      <button class="primary" data-act="writeStory" ${chosenImage()?.svg && !busy.story ? '' : 'disabled'}>Write the story with the chosen picture →</button>
    </div>
    ${busyHtml('refine')}${errHtml('refine')}${errHtml('story')}
  </section>` : ''}
  ${earlier.length ? `
  <section class="card">
    <details class="rounds"><summary>Earlier rounds (${earlier.length}) — tap a picture to choose it</summary>
    ${earlier.map((rd, k) => `
      <div class="round">
        <div class="mono">Prompt v${rd.promptVersion}: ${esc(state.imagePrompts[rd.promptVersion - 1])}</div>
        ${rd.feedback ? `<div><b>Feedback:</b> ${esc(rd.feedback)}</div>` : ''}
        <div class="gallery">${rd.images.map((x, i) => picSlot(x, k, i, true)).join('')}</div>
      </div>`).join('')}
    </details>
  </section>` : ''}`;
}

function viewStory() {
  const s = state.story;
  const c = chosenImage();
  return `
  ${busyHtml('story')}${errHtml('story')}
  ${s ? `
  <section class="card">
    <div class="cols">
      <div>${c?.svg ? `<div class="pic on">${img(c)}</div>` : ''}</div>
      <div><h2>${who('ai')}${esc(s.title)}</h2>${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
        <div class="row"><button class="ghost" data-act="writeStory" ${busy.story ? 'disabled' : ''}>↻ Write it again</button></div>
      </div>
    </div>
  </section>
  <section class="card">
    <h2>${who('grown')}Your review of the story</h2>
    <p class="hint">What works, what doesn't — kept as a note with this story.</p>
    <textarea data-bind="review" placeholder="e.g. Lovely ending; the middle is a bit long for a 4-year-old.">${esc(state.review)}</textarea>
  </section>
  <section class="card">
    <h2>${who('grown')}Read it aloud</h2>
    <p class="hint">Record yourself reading the story so it can be played back later.</p>
    <div class="row">
      <button class="ghost rec" data-act="toggleRecording">${recorder ? '<span class="dot"></span> Stop recording' : '🎙️ ' + (narration ? 'Record again' : 'Start recording')}</button>
      ${narration ? `<audio controls src="${narration.url}"></audio><a class="ghost" href="${narration.url}" download="narration.webm">Download</a>` : ''}
    </div>
    ${errHtml('record')}
  </section>
  <section class="card kid">
    <h2>${who('kid')}How did the story make you feel?</h2>
    <div class="chips">${config.reactions.map((r) => `<button class="chip ${state.reactions.includes(r) ? 'on' : ''}" data-toggle="reactions" data-val="${r}"><span class="emo">${REACTION_EMOJI[r]?.[0] || '⭐'}</span>${REACTION_EMOJI[r]?.[1] || r}</button>`).join('')}</div>
  </section>
  <section class="card">
    <div class="row"><button class="primary" data-act="makeBook" ${busy.book ? 'disabled' : ''}>Make the picture book →</button></div>
  </section>` : ''}`;
}

function viewBook() {
  const done = state.book;
  return `
  <section class="card">
    <h2>${who('ai')}${done ? 'Your picture book is ready' : 'Making the picture book'}</h2>
    ${busyHtml('book')}${errHtml('book')}
    ${!done && state.pages.length ? state.pages.map((p, i) => {
      const x = state.pageImages[i];
      const pic = x?.svg ? img(x) : x?.error ? `<div class="ph">⚠️ failed <button class="ghost" data-repage="${i}">retry</button></div>` : `<div class="ph">${state.pagePrompts[i] ? 'drawing…' : 'waiting'}</div>`;
      return `<div class="pagework">${pic}<div><b>Page ${i + 1}.</b> ${esc(p)}${state.pagePrompts[i] ? `<div class="hint mono">${esc(state.pagePrompts[i])}</div>` : ''}</div></div>`;
    }).join('') : ''}
    ${done ? `<div class="row"><button class="primary" data-act="downloadBook">⬇ Download book (HTML)</button><button class="ghost" data-act="makeBook" ${busy.book ? 'disabled' : ''}>↻ Remake the book</button></div>` : ''}
  </section>
  ${done ? `<div class="book">${state.book.map((p) => `<div class="page">${img(p)}<p>${esc(p.text)}</p></div>`).join('')}</div>` : ''}`;
}

// ---------- events ----------
const ACTIONS = { adapt, extract, getIdeas, makeCover, refineImages, writeStory, toggleRecording, makeBook, downloadBook };

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('button, [data-choose]');
  if (!t) return;
  const d = t.dataset;
  if (d.go) { state.step = d.go; save(); render(); return; }
  if (d.act) { ACTIONS[d.act](); return; }
  if (d.toggle) { // human_2 select: r4*, r5*, r19*
    const arr = state[d.toggle];
    const i = arr.indexOf(d.val);
    if (i >= 0) arr.splice(i, 1); else arr.push(d.val);
    save(); render(); return;
  }
  if (d.idea !== undefined) { // P2.2 human_2 select r8* → r9*
    const i = Number(d.idea);
    state.pickedIdeas = state.pickedIdeas.includes(i) ? state.pickedIdeas.filter((x) => x !== i) : [...state.pickedIdeas, i];
    delete errors.cover; save(); render(); return;
  }
  if (d.choose) { // P4.1 human_2 select r13* → r15
    const [round, index] = d.choose.split(':').map(Number);
    const changed = !state.chosen || state.chosen.round !== round || state.chosen.index !== index;
    state.chosen = { round, index };
    if (changed && state.story) resetStory();
    delete errors.story; save(); render(); return;
  }
  if (d.redraw) { const [r, i] = d.redraw.split(':').map(Number); redrawOne(r, i); return; }
  if (d.repage !== undefined) { drawPages([Number(d.repage)]); }
});

document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.bind) { state[t.dataset.bind] = t.value; save(); }
  if (t.dataset.bindRound) { currentRound()[t.dataset.bindRound] = t.value; save(); }
});

document.getElementById('reset').addEventListener('click', () => {
  if (!confirm('Start a new book? The current one will be cleared.')) return;
  state = blank(); narration = null; save(); render();
});

fetch('/api/config').then((r) => r.json()).then((c) => { config = c; render(); }).catch(() => {});
// Clear transient half-finished generations from a previous page load.
state.rounds.forEach((r) => { r.images = r.images.map((x) => x || { error: 'interrupted' }); });
state.pageImages = state.pageImages.map((x) => x || { error: 'interrupted' });
render();
