import { state, on } from './state.js';
import { $, el, api, imgFor, downloadPng } from './util.js';
import { initT2I } from './t2i.js';
import { initI2I } from './i2i.js';
import { initRedraw } from './redraw.js';

function goToTab(name) {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
}

function renderSaved() {
  const box = $('#saved');
  box.innerHTML = '';
  if (!state.savedDesigns.length) return box.append(el('span', { class: 'empty', text: 'Designs you save appear here.' }));
  state.savedDesigns.forEach((d, i) => {
    const img = imgFor(d, `Saved design ${i + 1}`);
    img.title = `Saved from ${d.source} — click to download PNG`;
    img.addEventListener('click', () => downloadPng(d, `filigree-design-${i + 1}`));
    box.append(img);
  });
}

async function main() {
  state.config = await api('/api/config');
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => goToTab(b.dataset.tab)));
  initT2I();
  initI2I({ goToTab });
  initRedraw();
  on('saved', renderSaved);
}

main();
