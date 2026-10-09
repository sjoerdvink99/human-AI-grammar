// Process 2 — I2I Iteration
// (reference_image_1 + image_prompt_1) -[human specify]-> (+ image_weight_1) -[model generate]~-> (render_1)
import { state, on, setRender } from './state.js';
import { $, el, api, imgFor, setStatus, elapsed, renderLibrary, svgToBase64DataUrl, downloadPng } from './util.js';

let current = null; // the render currently shown

export function initI2I({ goToTab }) {
  renderLibrary($('#i2i-library'), state.config.library, $('#i2i-prompt'));

  const weight = $('#i2i-weight');
  const out = $('#i2i-weight-out');
  weight.addEventListener('input', () => (out.textContent = Number(weight.value).toFixed(2)));

  const file = $('#i2i-file');
  const drop = $('#i2i-drop');
  file.addEventListener('change', () => file.files[0] && loadFile(file.files[0]));
  drop.addEventListener('dragover', (e) => (e.preventDefault(), drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });

  $('#i2i-generate').addEventListener('click', generate);
  $('#i2i-download').addEventListener('click', () => current && downloadPng(current, 'filigree-render'));
  $('#i2i-redraw').addEventListener('click', () => {
    if (!current) return;
    setRender({ svg: current.svg, width: current.width, height: current.height });
    goToTab('redraw');
  });

  on('saved', renderSavedPicker);
  on('use-as-reference', (image) => {
    useImage(image, 'Saved design');
    goToTab('i2i');
  });
  renderSavedPicker();
}

function renderSavedPicker() {
  const box = $('#i2i-from-saved');
  box.innerHTML = '';
  if (!state.savedDesigns.length) return;
  box.append(el('span', { class: 'mini-label', text: 'or use a saved design:' }));
  for (const d of state.savedDesigns) {
    const img = imgFor(d, 'Saved design');
    img.title = 'Use as reference';
    img.addEventListener('click', () => useImage(d, 'Saved design'));
    box.append(img);
  }
}

function useImage(image, name) {
  setReference({ dataUrl: svgToBase64DataUrl(image.svg), width: image.width, height: image.height, name });
}

function loadFile(f) {
  if (f.size > 8 * 1024 * 1024) return setStatus($('#i2i-status'), 'Image is larger than 8 MB.', 'error');
  const reader = new FileReader();
  reader.onload = () => {
    const probe = new Image();
    probe.onload = () => setReference({ dataUrl: reader.result, width: probe.naturalWidth || 512, height: probe.naturalHeight || 512, name: f.name });
    probe.onerror = () => setStatus($('#i2i-status'), 'Could not read that image.', 'error');
    probe.src = reader.result;
  };
  reader.readAsDataURL(f);
}

function setReference(ref) {
  state.referenceImage = ref;
  const prev = $('#i2i-ref-preview');
  prev.src = ref.dataUrl;
  prev.hidden = false;
  $('#i2i-drop-text').textContent = ref.name + ' — click to replace';
  const view = $('#i2i-ref-view');
  view.className = 'frame';
  view.innerHTML = '';
  view.append(el('img', { src: ref.dataUrl, alt: 'Reference' }));
  setStatus($('#i2i-status'), '');
}

/** Output canvas: the size preset whose aspect ratio is closest to the reference. */
function outputSize(ref) {
  const r = ref.width / ref.height;
  return state.config.sizes.reduce((best, s) =>
    Math.abs(Math.log(s.width / s.height / r)) < Math.abs(Math.log(best.width / best.height / r)) ? s : best
  );
}

async function generate() {
  const status = $('#i2i-status');
  const ref = state.referenceImage;
  const image_prompt = $('#i2i-prompt').value.trim();
  if (!ref) return setStatus(status, 'Upload a sketch or reference image first.', 'error');
  if (!image_prompt) return setStatus(status, 'Add a text description.', 'error');
  const image_weight = Number($('#i2i-weight').value);
  const { width, height } = outputSize(ref);

  const btn = $('#i2i-generate');
  btn.disabled = true;
  const stop = elapsed(status, 'Rendering filigree from the reference…');
  try {
    const { render } = await api('/api/i2i', { reference_image: ref.dataUrl, image_prompt, image_weight, width, height });
    const result = { ...render, image_prompt, image_weight, refUrl: ref.dataUrl };
    state.i2iResults.unshift(result);
    show(result);
    renderResults();
    setStatus(status, 'Done. Adjust the weight or description to generate more results, or redraw details.');
  } catch (e) {
    setStatus(status, e.message, 'error');
  } finally {
    stop();
    btn.disabled = false;
  }
}

function show(result) {
  current = result;
  const view = $('#i2i-render-view');
  view.className = 'frame';
  view.innerHTML = '';
  view.append(imgFor(result, 'Rendering'));
  $('#i2i-render-caption').textContent = `Result · weight ${result.image_weight.toFixed(2)} · “${result.image_prompt}”`;
  $('#i2i-download').disabled = false;
  $('#i2i-redraw').disabled = false;
  renderResults();
}

function renderResults() {
  const box = $('#i2i-results');
  box.innerHTML = '';
  for (const r of state.i2iResults) {
    box.append(
      el('div', { class: 'card' + (r === current ? ' selected' : ''), onclick: () => show(r) }, [
        imgFor(r),
        el('div', { class: 'meta', text: `w ${r.image_weight.toFixed(2)} · ${r.image_prompt.slice(0, 40)}` }),
      ])
    );
  }
}
