// Process 4: image_tags_1 + voice_tags_1 + literature_labels_1 -[human select]-> attributes_1
import { h, api, toast } from '../lib.js';

export async function attributesView(state) {
  const src = await api('/api/attribute-sources');
  const selected = new Set(state.attributes);
  const counter = h('span', {});
  const chosen = h('div', { class: 'chips' });
  const chipEls = [];

  const redraw = () => {
    counter.textContent = `${selected.size} selected`;
    chosen.replaceChildren(...[...selected].map((a) => h('span', { class: 'chip on' }, a, h('button', { class: 'x', onclick: () => toggle(a) }, '×'))));
    chipEls.forEach(({ el, text }) => el.classList.toggle('on', selected.has(text)));
  };
  const toggle = (t) => { selected.has(t) ? selected.delete(t) : selected.add(t); redraw(); };
  const chip = (text, extra) => {
    const el = h('button', { class: 'chip', onclick: () => toggle(text) }, text, extra ? h('span', { class: 'muted small' }, ` ${extra}`) : null);
    chipEls.push({ el, text });
    return el;
  };
  const column = (title, list, note) => h('div', { class: 'card col' }, h('h3', {}, title), h('p', { class: 'muted small' }, note),
    list.length ? h('div', { class: 'chips' }, list) : h('p', { class: 'muted' }, 'none yet'));

  const litEditor = h('textarea', { rows: 3, value: src.literature.join(', ') });
  const view = h('div', {},
    h('h2', {}, 'Choose rating attributes'),
    h('p', { class: 'muted' }, 'Pick the attributes robots and voices will be rated on, drawing on the participants’ own tags and established labels from the literature. Numbers show support (tag + endorsements).'),
    h('div', { class: 'cols3' },
      column('From robot tags', src.image.map((s) => chip(s.text, s.support)), 'process 2'),
      column('From voice tags', src.voice.map((s) => chip(s.text, s.support)), 'process 3'),
      h('div', { class: 'card col' }, h('h3', {}, 'Literature labels'), h('div', { class: 'chips' }, src.literature.map((l) => chip(l))),
        h('details', {}, h('summary', {}, 'Edit list'), litEditor, h('button', { onclick: async () => {
          await api('/api/literature-labels', { method: 'PUT', body: { labels: litEditor.value.split(/[,\n]/) } }); state.refresh();
        } }, 'Save labels')))),
    h('div', { class: 'card' }, h('h3', {}, 'Selected attributes ', counter), chosen,
      h('button', { class: 'primary', onclick: async () => {
        try { await api('/api/attributes', { method: 'PUT', body: { attributes: [...selected] } }); toast('Attributes saved'); state.refresh(); }
        catch (e) { toast(e.message, true); }
      } }, 'Save attributes'),
      state.attributes.length && (await api('/api/ratings/image/raw')).length
        ? h('p', { class: 'muted small' }, 'Note: changing attributes after ratings were collected excludes ratings on removed attributes.') : null));
  redraw();
  return view;
}
