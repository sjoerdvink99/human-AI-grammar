// Sandbox mode — process 4 (Customize Sandbox Theme).
//  poly_assets* -[human select]-> selected_assets* -[human assign]-> asset_categories*
//  -[human specify]-> theme -[tool_4 compose]-> sandbox_scene + custom_proxy_library*
import * as THREE from 'three';
import { state, commit, resetToDefaultLibrary } from './state.js';
import { composeSandbox } from './shared/compose.js';
import { CATEGORIES } from './shared/library.js';
import { buildModel, thumbnail } from './models.js';
import { el, toast, api } from './ui.js';

const ROLE_LABEL = { scene: 'Scene element', boundary: 'Boundary', obstacle: 'Obstacle', interactable: 'Interactable', game_object: 'Game object' };

export function initSandbox(root, { onUse }) {
  let assets = [];                 // poly_assets_1
  const selected = new Map();      // selected_assets_1: id -> asset
  const categories = {};           // asset_categories_1: id -> category
  let composed = null;             // { sandbox_scene, custom_proxy_library }
  let savedThemes = [];
  let active = false;

  const search = el('input', { type: 'search', placeholder: 'Search the model library (e.g. space, forest, chair)…', class: 'search' });
  let searchTimer;
  search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadAssets, 250); });
  const grid = el('div', { class: 'cards' });
  const selList = el('div', { class: 'sel-list' });
  const themeInput = el('textarea', { rows: 2, placeholder: 'Describe the game theme, e.g. “Haunted castle where the player gathers lost souls”' });
  const errorsEl = el('ul', { class: 'errors' });
  const preview = el('div', { class: 'preview' });
  const savedEl = el('div', { class: 'saved' });

  root.append(
    el('div', { class: 'sandbox-left' }, el('h3', {}, 'Model library'), search, grid),
    el('aside', { class: 'panel' },
      el('section', {}, el('h3', {}, 'Selected models & roles'), selList),
      el('section', {}, el('h3', {}, 'Theme'), themeInput,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: compose }, 'Compose theme')), errorsEl),
      el('section', {}, preview),
      el('section', {}, el('h3', {}, 'Saved themes'), savedEl)));

  async function loadAssets() {
    try {
      ({ assets } = await api(`/api/assets?q=${encodeURIComponent(search.value)}`));
    } catch (e) { toast(`Model library unavailable: ${e.message}`); assets = []; }
    renderGrid();
  }

  function renderGrid() {
    grid.replaceChildren(...assets.map((a) => el('div', {
      class: `card ${selected.has(a.id) ? 'on' : ''}`,
      title: a.tags.join(', '),
      onclick: () => {
        // human_1 select
        if (selected.has(a.id)) { selected.delete(a.id); delete categories[a.id]; } else selected.set(a.id, a);
        composed = null;
        renderGrid(); renderSelected(); renderPreview();
      },
    }, el('img', { src: thumbnail(`asset-${a.id}`, a.parts) }), el('div', { class: 'card-name' }, a.name), el('div', { class: 'card-extra' }, a.tags.slice(0, 3).join(' · ')))));
  }

  function renderSelected() {
    if (!selected.size) { selList.replaceChildren(el('p', { class: 'muted' }, 'Click models in the library to pick them for your theme.')); return; }
    selList.replaceChildren(...[...selected.values()].map((a) => {
      const menu = el('select', { onchange: (e) => { categories[a.id] = e.target.value; composed = null; renderPreview(); } },
        el('option', { value: '' }, '— role —'),
        ...CATEGORIES.map((c) => { const o = el('option', { value: c }, ROLE_LABEL[c]); if (categories[a.id] === c) o.selected = true; return o; }));
      // human_1 assign
      return el('div', { class: 'sel-row' }, el('img', { class: 'thumb', src: thumbnail(`asset-${a.id}`, a.parts) }), el('span', {}, a.name), menu);
    }));
  }

  function compose() {
    // tool_4 compose
    const result = composeSandbox([...selected.values()], categories, themeInput.value);
    errorsEl.replaceChildren(...(result.errors || []).map((e) => el('li', {}, e)));
    composed = result.errors ? null : result;
    renderPreview();
  }

  // ---- preview of sandbox_scene ----
  const previewCanvas = el('canvas', { class: 'preview-canvas' });
  const pr = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true });
  const pscene = new THREE.Scene();
  const pcam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  let spin = 0;

  function renderPreview() {
    if (!composed) { preview.replaceChildren(); return; }
    const { sandbox_scene: s, custom_proxy_library: lib } = composed;
    pscene.clear();
    pscene.background = new THREE.Color(s.palette.sky);
    pscene.fog = new THREE.Fog(s.palette.fog, 15, 50);
    pscene.add(new THREE.HemisphereLight('#fff', s.palette.ground, 1.4));
    const sun = new THREE.DirectionalLight('#fff', 1.4); sun.position.set(4, 8, 3); pscene.add(sun);
    const g = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: s.palette.ground }));
    g.rotation.x = -Math.PI / 2; pscene.add(g);
    for (const e of s.sceneElements) {
      const m = buildModel(s.sceneModels[e.assetId]);
      m.position.set(e.position.x, 0, e.position.z); m.rotation.y = e.rotationY; m.scale.setScalar(e.scale);
      pscene.add(m);
    }
    lib.forEach((p, i) => {
      const m = buildModel(p.parts);
      const a = (i / lib.length) * Math.PI * 2;
      m.position.set(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5);
      pscene.add(m);
    });
    preview.replaceChildren(
      el('h3', {}, `Preview · ${s.name}`), previewCanvas,
      el('p', { class: 'muted' }, `${s.sceneElements.length} scene elements · ${lib.length} proxies (${CATEGORIES.filter((c) => c !== 'scene').map((c) => `${lib.filter((p) => p.category === c).length} ${ROLE_LABEL[c].toLowerCase()}`).join(', ')})`),
      el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: () => useTheme(composed, true) }, 'Use in Build')));
    const w = preview.clientWidth || 360;
    pr.setSize(w, w * 9 / 16, false);
  }

  async function useTheme(theme, save) {
    state.proxy_library = theme.custom_proxy_library;          // custom_proxy_library replaces proxy_library
    state.virtual_scene.environment = theme.sandbox_scene;      // sandbox_scene becomes the environment
    commit('theme');
    if (save) {
      try { await api('/api/themes', theme); } catch (e) { toast(`Theme not saved: ${e.message}`); }
      loadSaved();
    }
    toast(`Theme “${theme.sandbox_scene.name}” is active in Build.`);
    onUse();
  }

  async function loadSaved() {
    try { savedThemes = await api('/api/themes'); } catch { savedThemes = []; }
    savedEl.replaceChildren(
      el('div', { class: 'row wrap' },
        el('button', { class: `chip ${!state.virtual_scene.environment ? 'on' : ''}`, onclick: () => { resetToDefaultLibrary(); commit('theme'); loadSaved(); toast('Default Adventure theme restored.'); } }, 'Adventure (default)'),
        ...savedThemes.map((t) => el('button', { class: `chip ${state.virtual_scene.environment?.id === t.sandbox_scene.id ? 'on' : ''}`, onclick: () => useTheme(t, false) }, t.sandbox_scene.name))));
  }

  function frame() {
    if (active && composed) {
      spin += 0.004;
      pcam.position.set(Math.cos(spin) * 19, 7, Math.sin(spin) * 19);
      pcam.lookAt(0, 0.8, 0);
      pr.render(pscene, pcam);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    show() { active = true; if (!assets.length) loadAssets(); renderSelected(); loadSaved(); },
    hide() { active = false; },
  };
}
