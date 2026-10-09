// Process 5: city → interaction types → English examples → French translations (flashcards).
import { $, el, api, withBusy } from './common.js';

const state = { interaction_types: [], english_examples: [], french_examples: [] };

function render() {
  $('fc-types').innerHTML = '';
  state.interaction_types.forEach((t) => $('fc-types').append(el('li', {}, t)));
  $('fc-cards').innerHTML = '';
  state.english_examples.forEach((ex, i) => {
    const fr = state.french_examples[i];
    const card = el('div', { class: 'flashcard', title: fr ? 'Click to flip' : '' },
      el('div', { class: 'inner' },
        el('div', { class: 'face front' }, el('div', { class: 'kind' }, `${ex.type} · English`), el('div', { class: 'text' }, ex.text)),
        el('div', { class: 'face back' }, el('div', { class: 'kind' }, 'Français'), el('div', { class: 'text' }, fr || '—'))));
    card.addEventListener('click', () => fr && card.classList.toggle('flipped'));
    $('fc-cards').append(card);
  });
  $('fc-examples').disabled = !state.interaction_types.length;
  $('fc-translate').disabled = !state.english_examples.length;
}

async function interactions() {
  await withBusy($('fc-interactions'), async () => {
    const { interaction_types } = await api('flashcards/interactions', { city: $('city').value });
    Object.assign(state, { interaction_types, english_examples: [], french_examples: [] });
  });
  render();
}
async function examples() {
  await withBusy($('fc-examples'), async () => {
    const { english_examples } = await api('flashcards/examples', { interaction_types: state.interaction_types });
    Object.assign(state, { english_examples, french_examples: [] });
  });
  render();
}
async function translate() {
  await withBusy($('fc-translate'), async () => {
    const { french_examples } = await api('flashcards/translate', { english_examples: state.english_examples });
    state.french_examples = french_examples;
  });
  render();
}

export function initFlashcards() {
  render();
  $('fc-interactions').addEventListener('click', () => interactions().catch(() => {}));
  $('fc-examples').addEventListener('click', () => examples().catch(() => {}));
  $('fc-translate').addEventListener('click', () => translate().catch(() => {}));
  $('fc-run').addEventListener('click', async () => {
    $('fc-run').classList.add('busy');
    try { await interactions(); await examples(); await translate(); } catch { /* toast shown */ }
    $('fc-run').classList.remove('busy');
  });
}
