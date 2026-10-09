// Processes 2 (kind = 'image') and 3 (kind = 'voice'): open-ended tagging loop.
//   items -[human assign]-> tags_1 -[human evaluate]-> tag_feedback_1 -[human assign]-> tags_2
//   -[tool_2 modify]-> tags_1 (loop: next item / next participant)
import { h, api, toast, robotImg, audioEl, participant, requireParticipant } from '../lib.js';

const ui = { image: { itemId: null }, voice: { itemId: null } };

function items(state, kind) {
  return kind === 'image'
    ? state.robot_images.map((r) => ({ id: r.id, title: r.name, stimulus: () => robotImg(r, 'robot-large') }))
    : state.voices.map((v, i) => ({ id: v.id, title: `Voice ${i + 1}`, stimulus: () => h('div', { class: 'voice-stim' }, h('div', { class: 'big-icon' }, '🔊'), audioEl(v.audio, { autoplay: false })) }));
}

function tagInput(list, onChange) {
  const chips = h('div', { class: 'chips' });
  const input = h('input', { placeholder: 'type a word or short phrase, press Enter' });
  const redraw = () => chips.replaceChildren(...list.map((t, i) => h('span', { class: 'chip on' }, t,
    h('button', { class: 'x', title: 'remove', onclick: () => { list.splice(i, 1); redraw(); onChange?.(); } }, '×'))));
  const add = () => {
    for (const t of input.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) if (!list.includes(t)) list.push(t);
    input.value = ''; redraw(); onChange?.();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  input.addEventListener('blur', add);
  redraw();
  return h('div', {}, chips, input);
}

export async function taggingView(state, kind) {
  const all = items(state, kind);
  const noun = kind === 'image' ? 'robot' : 'voice';
  if (!all.length) return h('p', {}, kind === 'voice' ? 'No voices yet — create voices in tab 1 first.' : 'No robot images.');
  const me = participant();
  const summary = await api(`/api/tags/${kind}/summary`);
  // pick the next item this participant has not tagged yet
  const tagLists = await Promise.all(all.map((it) => api(`/api/tags/${kind}/${it.id}`)));
  const done = new Set(all.filter((_, i) => tagLists[i].some((t) => t.created_by === me || t.endorsed_by.includes(me))).map((it) => it.id));
  if (!all.some((it) => it.id === ui[kind].itemId)) ui[kind].itemId = (all.find((it) => !done.has(it.id)) || all[0]).id;
  const item = all.find((it) => it.id === ui[kind].itemId);
  const existing = tagLists[all.indexOf(item)];

  const nav = h('div', { class: 'item-nav' }, all.map((it) => h('button', {
    class: `chip ${it.id === item.id ? 'on' : ''} ${done.has(it.id) ? 'done' : ''}`,
    onclick: () => { ui[kind].itemId = it.id; state.refresh(); },
  }, it.title, done.has(it.id) ? ' ✓' : '')));

  const first = [], more = [];
  const feedback = new Map(); // tag_id -> {rating, flag}
  const panel = h('div', { class: 'card' });

  const step1 = () => panel.replaceChildren(
    h('h3', {}, `Step 1 · Describe this ${noun}`),
    h('p', { class: 'muted' }, `Which words describe this ${noun}? Use your own words; one idea per tag.`),
    tagInput(first),
    h('button', { class: 'primary', onclick: () => { if (!requireParticipant()) return; step2(); } }, 'Next'));

  const others = existing.filter((t) => t.created_by !== me && t.status === 'active');
  const step2 = () => {
    if (!others.length) return step3();
    panel.replaceChildren(
      h('h3', {}, 'Step 2 · Judge tags from other participants'),
      h('p', { class: 'muted' }, 'How well does each tag fit? Flag tags that do not fit at all.'),
      h('div', { class: 'chips' }, h('span', { class: 'muted small' }, 'Your tags: '), first.map((t) => h('span', { class: 'chip on' }, t))),
      h('table', { class: 'feedback' }, others.map((t) => {
        const fb = feedback.get(t.id) || {};
        feedback.set(t.id, fb);
        const stars = h('span', { class: 'stars' });
        const flag = h('button', { class: 'chip flag', onclick: () => { fb.flag = !fb.flag; flag.classList.toggle('on', fb.flag); } }, 'doesn’t fit');
        const drawStars = () => stars.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', {
          class: `star ${fb.rating >= n ? 'on' : ''}`, title: `${n}/5`, onclick: () => { fb.rating = n; drawStars(); },
        }, '★')));
        drawStars();
        return h('tr', {}, h('td', { class: 'tagtext' }, t.text), h('td', {}, stars), h('td', {}, flag));
      })),
      h('div', { class: 'row' }, h('button', { onclick: step1 }, 'Back'), h('button', { class: 'primary', onclick: step3 }, 'Next')));
  };

  const step3 = () => panel.replaceChildren(
    h('h3', {}, 'Step 3 · Anything else?'),
    h('p', { class: 'muted' }, 'Having seen the other tags, add any further words that describe it.'),
    h('div', { class: 'chips' }, h('span', { class: 'muted small' }, 'Already added: '), first.map((t) => h('span', { class: 'chip on' }, t))),
    tagInput(more),
    h('div', { class: 'row' }, h('button', { onclick: step2 }, 'Back'), h('button', { class: 'primary', onclick: submit }, 'Submit')));

  async function submit() {
    const p = requireParticipant(); if (!p) return;
    try {
      const tags = await api(`/api/tags/${kind}/${item.id}`, { method: 'POST', body: {
        participant: p, new_tags: [...first, ...more],
        feedback: [...feedback.entries()].filter(([, f]) => f.rating || f.flag).map(([tag_id, f]) => ({ tag_id, ...f })),
      } });
      panel.replaceChildren(h('h3', {}, 'Thanks! Current tags for this item'), tagTable(tags),
        h('button', { class: 'primary', onclick: () => {
          const next = all.find((it) => it.id !== item.id && !done.has(it.id));
          ui[kind].itemId = next ? next.id : null; state.refresh();
        } }, `Next ${noun} →`));
    } catch (e) { toast(e.message, true); }
  }

  step1();
  return h('div', { class: 'two-col' },
    h('section', {}, h('h2', {}, `Tag ${noun}s`), nav, h('div', { class: 'row top' }, item.stimulus(), panel)),
    h('section', { class: 'side' }, h('details', {}, h('summary', {}, `All active ${noun} tags (researcher view)`), summaryList(summary))));
}

function tagTable(tags) {
  const mean = (r) => (r.length ? (r.reduce((s, x) => s + x.rating, 0) / r.length).toFixed(1) : '–');
  return h('table', {}, h('tr', {}, h('th', {}, 'tag'), h('th', {}, 'support'), h('th', {}, 'mean fit'), h('th', {}, 'flags'), h('th', {}, 'status')),
    tags.map((t) => h('tr', { class: t.status === 'removed' ? 'removed' : '' },
      h('td', {}, t.text), h('td', {}, 1 + t.endorsed_by.length), h('td', {}, mean(t.ratings)), h('td', {}, t.flags.length), h('td', {}, t.status))));
}

export function summaryList(summary) {
  if (!summary.length) return h('p', { class: 'muted' }, 'No tags yet.');
  return h('ul', { class: 'summary' }, summary.map((s) => h('li', {}, h('span', {}, s.text), h('span', { class: 'muted small' }, `${s.items} item${s.items > 1 ? 's' : ''} · support ${s.support}`))));
}
