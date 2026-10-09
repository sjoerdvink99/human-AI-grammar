// Processes 5 (kind = 'image') and 6 (kind = 'voice'):
//   items + attributes_1 -[human evaluate]-> ratings_raw_1 -[tool_2 compose]-> ratings_1
import { h, api, toast, robotImg, audioEl, participant, requireParticipant, shuffle, fmt } from '../lib.js';

export async function ratingView(state, kind) {
  const noun = kind === 'image' ? 'robot' : 'voice';
  if (state.attributes.length < 2) return h('p', {}, 'Select rating attributes in tab 4 first.');
  const items = kind === 'image'
    ? state.robot_images.map((r) => ({ id: r.id, title: r.name, stim: () => robotImg(r, 'robot-large') }))
    : state.voices.map((v, i) => ({ id: v.id, title: `Voice ${i + 1}`, stim: () => h('div', { class: 'voice-stim' }, h('div', { class: 'big-icon' }, '🔊'), audioEl(v.audio)) }));
  if (!items.length) return h('p', {}, `No ${noun}s to rate yet.`);

  const me = participant();
  const raw = await api(`/api/ratings/${kind}/raw`);
  const doneSet = new Set(raw.filter((r) => r.participant === me).map((r) => r.item_id));
  const order = shuffle(items, me + kind);
  const todo = order.filter((it) => !doneSet.has(it.id));
  const table = await api(`/api/ratings/${kind}`);

  const task = h('div', { class: 'card' });
  if (!me) task.append(h('p', {}, 'Enter a participant ID in the header to rate.'));
  else if (!todo.length) task.append(h('p', {}, `You have rated all ${items.length} ${noun}s. Thank you!`));
  else {
    const it = todo[0];
    const values = {};
    const attrs = shuffle(state.attributes, me + it.id);
    const submit = h('button', { class: 'primary', disabled: true, onclick: async () => {
      const p = requireParticipant(); if (!p) return;
      try {
        await api(`/api/ratings/${kind}`, { method: 'POST', body: { participant: p, rows: attrs.map((a) => ({ item_id: it.id, attribute: a, value: values[a] })) } });
        state.refresh();
      } catch (e) { toast(e.message, true); }
    } }, 'Submit & next');
    task.append(
      h('div', { class: 'progress' }, h('div', { style: { width: `${(100 * (items.length - todo.length)) / items.length}%` } })),
      h('p', { class: 'muted small' }, `${items.length - todo.length} of ${items.length} rated`),
      h('div', { class: 'row top' }, it.stim(),
        h('table', { class: 'likert' },
          h('tr', {}, h('th', {}, `This ${noun} is…`), h('th', { class: 'small muted', colSpan: 7 }, 'not at all ←→ extremely')),
          attrs.map((a) => {
            const cells = [1, 2, 3, 4, 5, 6, 7].map((n) => h('td', {}, h('button', { class: 'lk', onclick: (e) => {
              values[a] = n;
              e.target.closest('tr').querySelectorAll('.lk').forEach((b, i) => b.classList.toggle('on', i + 1 === n));
              submit.disabled = attrs.some((x) => !values[x]);
            } }, n)));
            return h('tr', {}, h('td', { class: 'tagtext' }, a), cells);
          }))),
      submit);
  }

  const nameOf = (id) => items.find((i) => i.id === id)?.title ?? id;
  const results = h('div', { class: 'card' },
    h('h3', {}, `${kind === 'image' ? 'Robot' : 'Voice'} ratings (mean, 1–7)`),
    h('a', { href: `/api/ratings/${kind}?format=csv`, download: `${kind}_ratings.csv` }, 'Download CSV'),
    h('div', { class: 'scroll' }, h('table', { class: 'heat' },
      h('tr', {}, h('th', {}, noun), table.attributes.map((a) => h('th', {}, a))),
      table.rows.map((r) => h('tr', {}, h('td', {}, nameOf(r.item_id)), table.attributes.map((a) => h('td', {
        title: `n=${r.n[a]}${r.sd[a] != null ? `, sd=${fmt(r.sd[a])}` : ''}`,
        style: { background: r.means[a] == null ? '' : `rgba(37,99,235,${((r.means[a] - 1) / 6) * 0.7})` },
      }, r.means[a] == null ? '–' : `${fmt(r.means[a], 1)}`)))))));

  return h('div', {}, h('h2', {}, `Rate ${noun}s`), task, results);
}
