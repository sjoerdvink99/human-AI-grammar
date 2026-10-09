import { store, subscribe, api } from './store.js';
import { initExplore, renderProjection, renderGroupAttrs, renderGroupTable } from './explore.js';
import { renderTuning, renderChips, selectPlayer } from './tuning.js';
import { initPropagation, renderReferences, renderPropagation, refreshReferences, setSelectPlayer } from './propagation.js';

setSelectPlayer(selectPlayer);

subscribe((what) => {
  if (what === 'group') {
    renderProjection();
    renderGroupAttrs();
    renderGroupTable();
    renderChips();
  }
  if (what === 'tuning') renderTuning();
  if (what === 'references') {
    renderReferences();
    renderChips();
    renderPropagation();
  }
  if (what === 'propagation') {
    renderPropagation();
    renderProjection();
  }
});

async function waitForProcess1() {
  const el = document.getElementById('p1-status');
  for (;;) {
    const s = await api('/api/status');
    el.innerHTML =
      `<span>provider: <b>${s.provider}</b></span>` +
      s.steps
        .map((st) => `<span class="step ${st.status}" title="${st.fallbackReason ? 'fallback: ' + st.fallbackReason.replace(/"/g, "'") : ''}">${st.status === 'running' ? '<span class="spinner"></span>' : '✓'} ${st.name}${st.provider ? ` (${st.provider}${st.fallbackReason ? ', fallback' : ''})` : ''}</span>`)
        .join('');
    if (s.status === 'ready') return;
    if (s.status === 'error') throw new Error(s.error);
    document.getElementById('tune-body').innerHTML = '<span class="spinner"></span> Process 1 is extracting preferences and computing embeddings…';
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function boot() {
  initExplore();
  initPropagation();
  await waitForProcess1();
  const { players, projections, adjacency } = await api('/api/players');
  store.players = players;
  store.byId = new Map(players.map((p) => [p.id, p]));
  store.projections = projections;
  store.adjacency = adjacency;
  renderProjection();
  renderGroupAttrs();
  renderGroupTable();
  renderTuning();
  await refreshReferences();
  window.addEventListener('resize', renderProjection);
}

boot().catch((e) => {
  document.getElementById('tune-body').innerHTML = `<div class="notice">${e.message}</div>`;
});
