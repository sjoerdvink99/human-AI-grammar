// Process 6: concept → traits → metaphors.
import { $, el, api, withBusy } from './common.js';

const state = { traits: [], metaphors: [] };

function render() {
  $('mt-trait-list').innerHTML = '';
  state.traits.forEach((t) => $('mt-trait-list').append(el('li', {}, t)));
  $('mt-list').innerHTML = '';
  state.metaphors.forEach((m) =>
    $('mt-list').append(el('div', { class: 'card' }, el('div', { class: 'meta' }, el('span', {}, m.trait)), el('p', {}, m.text))));
  $('mt-metaphors').disabled = !state.traits.length;
}

async function traits() {
  await withBusy($('mt-traits'), async () => {
    const { traits } = await api('metaphors/traits', { concept: $('concept').value });
    Object.assign(state, { traits, metaphors: [] });
  });
  render();
}
async function metaphors() {
  await withBusy($('mt-metaphors'), async () => {
    const { metaphors } = await api('metaphors/metaphors', { traits: state.traits });
    state.metaphors = metaphors;
  });
  render();
}

export function initMetaphors() {
  render();
  $('mt-traits').addEventListener('click', () => traits().catch(() => {}));
  $('mt-metaphors').addEventListener('click', () => metaphors().catch(() => {}));
  $('mt-run').addEventListener('click', async () => {
    $('mt-run').classList.add('busy');
    try { await traits(); await metaphors(); } catch { /* toast shown */ }
    $('mt-run').classList.remove('busy');
  });
}
