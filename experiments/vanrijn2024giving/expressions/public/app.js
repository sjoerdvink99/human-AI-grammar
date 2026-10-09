import { h, api, toast } from './lib.js';
import { createView } from './views/create.js';
import { taggingView } from './views/tagging.js';
import { attributesView } from './views/attributes.js';
import { ratingView } from './views/rating.js';
import { factorsView } from './views/factors.js';
import { matchVisualView, matchProfileView } from './views/match.js';

// One tab per process in the design.
const TABS = [
  { id: 'create', label: '1 · Create voices', render: createView },
  { id: 'tag-images', label: '2 · Tag robots', render: (s) => taggingView(s, 'image') },
  { id: 'tag-voices', label: '3 · Tag voices', render: (s) => taggingView(s, 'voice') },
  { id: 'attributes', label: '4 · Attributes', render: attributesView },
  { id: 'rate-images', label: '5 · Rate robots', render: (s) => ratingView(s, 'image') },
  { id: 'rate-voices', label: '6 · Rate voices', render: (s) => ratingView(s, 'voice') },
  { id: 'factors', label: '7 · Factors', render: factorsView },
  { id: 'match-visual', label: '8 · Match by look', render: matchVisualView },
  { id: 'match-profile', label: '9 · Match by profile', render: matchProfileView },
];

const pInput = document.getElementById('participant');
pInput.value = localStorage.getItem('participant') || '';
pInput.addEventListener('change', () => { localStorage.setItem('participant', pInput.value.trim()); show(); });

const nav = document.getElementById('tabs');
const main = document.getElementById('view');

async function show() {
  const id = location.hash.slice(1) || 'create';
  const tab = TABS.find((t) => t.id === id) || TABS[0];
  nav.replaceChildren(...TABS.map((t) => h('a', { href: `#${t.id}`, class: t === tab ? 'active' : '' }, t.label)));
  main.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
  try {
    const state = await api('/api/state');
    state.refresh = show;
    main.replaceChildren(await tab.render(state));
  } catch (e) {
    main.replaceChildren(h('p', { class: 'error' }, e.message));
    toast(e.message, true);
  }
}
window.addEventListener('hashchange', show);
show();
