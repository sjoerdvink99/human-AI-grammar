// Process 1 — T2I Divergence
// (keywords_1) -[human specify]-> (+ generation_settings_1) -[model generate]~-> (design_images_1)* -[human select]-> (design_1)
import { state, saveDesign, emit } from './state.js';
import { $, el, api, imgFor, setStatus, elapsed, renderLibrary } from './util.js';

let count = 2;
let selectedIndex = -1;

export function initT2I() {
  const { library, sizes, maxCount } = state.config;
  const keywords = $('#t2i-keywords');
  renderLibrary($('#t2i-library'), library, keywords);

  const size = $('#t2i-size');
  sizes.forEach((s, i) => size.append(el('option', { value: i, text: s.label })));

  const seg = $('#t2i-count');
  for (let n = 1; n <= maxCount; n++) {
    seg.append(el('button', { type: 'button', text: String(n), class: n === count ? 'active' : '', onclick: (e) => {
      count = n;
      [...seg.children].forEach((b) => b.classList.toggle('active', b === e.currentTarget));
    } }));
  }

  $('#t2i-generate').addEventListener('click', generate);
  $('#t2i-save').addEventListener('click', () => {
    if (!state.design) return;
    saveDesign(state.design, 'T2I');
    setStatus($('#t2i-status'), 'Design saved — see “Saved designs” below.');
  });
  $('#t2i-develop').addEventListener('click', () => {
    if (!state.design) return;
    emit('use-as-reference', state.design);
  });
}

async function generate() {
  const status = $('#t2i-status');
  const keywords = $('#t2i-keywords').value.trim();
  if (!keywords) return setStatus(status, 'Enter or pick at least one keyword.', 'error');
  const preset = state.config.sizes[Number($('#t2i-size').value)];
  const generation_settings = { width: preset.width, height: preset.height, count };

  // keep the previous batch available for comparison
  if (state.designImages.length) {
    state.t2iRounds.unshift({ keywords: state.designImages.keywords, images: state.designImages });
    renderRounds();
  }
  state.designImages = [];
  state.design = null;
  selectedIndex = -1;
  updateActions();

  const gallery = $('#t2i-gallery');
  gallery.innerHTML = '';
  for (let i = 0; i < count; i++) {
    gallery.append(el('div', { class: 'card loading', style: `aspect-ratio:${preset.width}/${preset.height}`, text: `Rendering ${i + 1}/${count}…` }));
  }
  const btn = $('#t2i-generate');
  btn.disabled = true;
  const stop = elapsed(status, `Generating ${count} alternative${count > 1 ? 's' : ''}…`);
  try {
    const { images, failed } = await api('/api/t2i', { keywords, generation_settings });
    images.keywords = keywords;
    state.designImages = images;
    renderGallery();
    setStatus(status, `${images.length} alternative${images.length > 1 ? 's' : ''} generated${failed ? ` (${failed} failed validation)` : ''}. Select one to save.`);
  } catch (e) {
    gallery.innerHTML = '';
    gallery.append(el('p', { class: 'empty', text: 'No images.' }));
    setStatus(status, e.message, 'error');
  } finally {
    stop();
    btn.disabled = false;
  }
}

function renderGallery() {
  const gallery = $('#t2i-gallery');
  gallery.innerHTML = '';
  state.designImages.forEach((image, i) => {
    const card = el('div', { class: 'card' + (i === selectedIndex ? ' selected' : ''), onclick: () => select(i) }, [
      imgFor(image, `Alternative ${i + 1}`),
      el('div', { class: 'meta', text: `Alternative ${i + 1} · ${image.width}×${image.height}` }),
    ]);
    gallery.append(card);
  });
}

function select(i) {
  selectedIndex = i;
  state.design = state.designImages[i];
  renderGallery();
  updateActions();
}

function updateActions() {
  $('#t2i-save').disabled = !state.design;
  $('#t2i-develop').disabled = !state.design;
}

function renderRounds() {
  const box = $('#t2i-rounds');
  box.innerHTML = '';
  state.t2iRounds.forEach((r, idx) => {
    const g = el('div', { class: 'gallery small' });
    r.images.forEach((image) =>
      g.append(el('div', { class: 'card', title: 'Save this design', onclick: () => saveDesign(image, 'T2I') }, [imgFor(image)]))
    );
    box.append(
      el('details', { class: 'round' }, [
        el('summary', { text: `Earlier round ${state.t2iRounds.length - idx}: “${r.keywords}” (click an image to save it)` }),
        g,
      ])
    );
  });
}
