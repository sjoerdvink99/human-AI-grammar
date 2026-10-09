import {
  parseMelody, parsePitch, pitchName, extractMetrics, intervals, similarityMatrix, mdsLayout,
  applyFilters, DEFAULT_FILTERS, kMedoids, agglomerative, clusterSummaries, METRICS, POLY_METRICS,
  composePolyphonic, sharedVoiceLinks, jaccard, toNotation,
} from './shared/music.js';
import { scatter, pianoRoll, play, groupedBars, CATEGORICAL, VOICE_COLORS } from './views.js';
import { createExplorer } from './explorer.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const PRESETS = {
  'Rising arch': 'C4:2 E4:2 G4:2 C5:4 B4:2 G4:2 E4:2',
  'Minor lilt': 'A3:3 C4:1 E4:2 D4:2 C4:3 B3:1 A3:4',
  'Syncopated': 'G4:1 R:1 G4:1 A4:2 G4:1 E4:2 D4:4 R:2 C4:2',
  'Pentatonic call': 'D4:2 E4:2 G4:4 A4:2 G4:2 E4:4',
};

// ---------------------------------------------------------------------------
// Application state — names follow the design's identifiers.
// ---------------------------------------------------------------------------
const state = {
  primer: PRESETS['Rising arch'],          // primer_1 / primer_2
  primerSource: null,                       // exported sample id when primer_2 was selected (P6)
  samplingSettings: null,                   // sampling_settings_1 / _2
  sets: [],                                 // versions of monophonic_samples (_2, _3, _4 …)
  activeSet: null,
  analysis: null,                           // music_metrics_1, similarities_1, layout_1
  clusteringSettings: { method: 'kmedoids', k: 4 },
  clusterLabels: null,                      // cluster_labels_1
  selectedClusters: new Set(),              // selected_clusters_1
  poly: null,                               // polyphonic_samples_1 + metrics + similarities + links + layout
  exported: { mono: [], poly: [] },         // exported_samples_1 / exported_polyphonic_samples_1
};
let setCounter = 0;
let roundCounter = 0;

// ---------------------------------------------------------------------------
// P1 / P6 — primer + sampling settings [human specify], [model generate]~, [tool modify]
// ---------------------------------------------------------------------------
const presetSel = $('#preset');
presetSel.innerHTML = '<option value="">—</option>' + Object.keys(PRESETS).map(k => `<option>${k}</option>`).join('');
presetSel.onchange = () => { if (PRESETS[presetSel.value]) { setPrimer(PRESETS[presetSel.value], null); } };
$('#primer').addEventListener('input', () => { state.primer = $('#primer').value; renderPrimer(); });
$('#play-primer').onclick = () => play([parseMelody(state.primer).notes]);
$('#s-temp').addEventListener('input', () => { $('#s-temp-out').textContent = Number($('#s-temp').value).toFixed(1); });

function setPrimer(text, sourceId) {
  state.primer = text;
  state.primerSource = sourceId;
  $('#primer').value = text;
  const src = $('#primer-source');
  src.classList.toggle('hidden', !sourceId);
  src.innerHTML = sourceId ? `Primer selected from exported sample <strong>${esc(sourceId)}</strong> (P6). <button id="clear-src" class="link">use as ordinary primer</button>` : '';
  if (sourceId) $('#clear-src').onclick = () => setPrimer(state.primer, null);
  renderPrimer();
}

function renderPrimer() {
  const p = parseMelody(state.primer);
  const box = $('#primer-roll'); box.innerHTML = '';
  box.appendChild(pianoRoll([p.notes], { width: 260, height: 60 }));
  $('#primer-errors').textContent = p.errors.length ? `Unrecognised: ${p.errors.join(' ')}` : (!p.notes.length ? 'Primer needs at least one note.' : '');
  $('#generate').textContent = state.primerSource ? 'Generate from exported primer' : 'Generate samples';
}

function readSamplingSettings() {
  return {
    count: Number($('#s-count').value),
    steps: Number($('#s-steps').value),
    temperature: Number($('#s-temp').value),
    low: parsePitch($('#s-low').value.trim()) ?? 55,
    high: parsePitch($('#s-high').value.trim()) ?? 84,
    key: $('#s-key').value,
  };
}

function fillSamplingSettings(s) {
  $('#s-count').value = s.count; $('#s-steps').value = s.steps; $('#s-temp').value = s.temperature;
  $('#s-temp-out').textContent = Number(s.temperature).toFixed(1);
  $('#s-low').value = pitchName(s.low); $('#s-high').value = pitchName(s.high); $('#s-key').value = s.key;
}

$('#generate').onclick = async () => {
  const p = parseMelody(state.primer);
  if (!p.notes.length || p.errors.length) { renderPrimer(); return; }
  state.samplingSettings = readSamplingSettings();
  const fromExport = state.primerSource;
  const btn = $('#generate'); const status = $('#gen-status');
  btn.disabled = true;
  const t0 = Date.now();
  const tick = setInterval(() => { status.innerHTML = `<span class="spinner"></span> Sampling ${state.samplingSettings.count} melodies… ${Math.round((Date.now() - t0) / 1000)}s`; }, 250);
  try {
    const res = await fetch('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ primer: state.primer, settings: state.samplingSettings, validate: !fromExport }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || res.statusText);
    clearInterval(tick);
    roundCounter += 1;
    const r = roundCounter;
    const samples = out.samples.map((s, i) => ({
      id: `R${r}-${String(i + 1).padStart(2, '0')}`, text: s.text, notes: s.notes, round: r, primerLen: p.length,
    }));
    const set = addSet({
      label: `Round ${r}${fromExport ? ` · re-primed from ${fromExport}` : ''}`,
      version: fromExport ? 'monophonic_samples_4' : 'monophonic_samples_2',
      samples, primer: state.primer, settings: out.settings,
    });
    status.innerHTML = `${samples.length} of ${out.raw.length} sampled melodies kept${fromExport ? ' (no filtering in P6)' : ' after validation'}.`
      + (out.dropped.length ? ` <details><summary>${out.dropped.length} dropped</summary><ul>${out.dropped.map(d => `<li><code>${esc(d.text.slice(0, 60))}</code> — ${esc(d.reason)}</li>`).join('')}</ul></details>` : '')
      + ' <button class="link" id="regen">Regenerate</button>';
    $('#regen').onclick = () => $('#generate').click();
    activateSet(set.id);
  } catch (e) {
    clearInterval(tick);
    status.innerHTML = `<span class="err">Generation failed: ${esc(e.message)}</span> <button class="link" id="retry">Retry</button>`;
    $('#retry').onclick = () => $('#generate').click();
  } finally {
    btn.disabled = false;
  }
};

// ---------------------------------------------------------------------------
// Sample-set versions
// ---------------------------------------------------------------------------
function addSet(s) {
  const set = { id: `set${++setCounter}`, ...s };
  state.sets.push(set);
  return set;
}

function renderSets() {
  const ul = $('#set-list');
  ul.innerHTML = state.sets.map(s => `<li data-id="${s.id}" class="${s.id === state.activeSet ? 'active' : ''}">
    <div><strong>${esc(s.label)}</strong> <span class="hint">${s.samples.length} samples</span></div>
    <div class="hint mono">${s.version}${s.filters ? ' · filtered' : ''}</div></li>`).reverse().join('') || '<li class="muted">No samples yet.</li>';
  ul.querySelectorAll('li[data-id]').forEach(li => li.onclick = () => activateSet(li.dataset.id));
  const a = activeSamples();
  $('#active-set').textContent = a ? `${state.sets.find(s => s.id === state.activeSet).label} · ${a.length} samples` : '';
}

function activeSamples() {
  return state.sets.find(s => s.id === state.activeSet)?.samples || null;
}

function activateSet(id) {
  state.activeSet = id;
  renderSets();
  runAnalysis();
  resetClusters();
  state.poly = null;
  if (currentTab === 'poly') runPolyphony(); else renderPolyPlaceholder();
}

// ---------------------------------------------------------------------------
// P2 — [tool extract] metrics, [tool match] similarities, [tool translate] layout,
//      then the explorer (view settings, overview, select, detail, mark, export)
// ---------------------------------------------------------------------------
const MONO_KEYS = METRICS.map(m => m.key);

function runAnalysis() {
  const samples = activeSamples() || [];
  const metrics = samples.map(s => extractMetrics(s.notes));                         // music_metrics_1
  const similarities = samples.length ? similarityMatrix(metrics, MONO_KEYS, samples.map(s => intervals(s.notes))) : []; // similarities_1
  const layout = mdsLayout(similarities);                                              // layout_1
  state.analysis = { samples, metrics, similarities, layout };
  monoExplorer.setData({ items: samples, metrics, layout });
}

async function exportItems(kind, items) {
  const res = await fetch('/api/export', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, items: items.map(it => ({ id: it.id, voices: kind === 'monophonic' ? [it.text] : it.voiceNotes.map(toNotation) })) }),
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  const byId = new Map(out.files.map(f => [f.id, f.url]));
  const list = kind === 'monophonic' ? state.exported.mono : state.exported.poly;
  for (const it of items) {
    const prev = list.findIndex(x => x.item.id === it.id);
    const entry = { item: it, url: byId.get(it.id) };
    if (prev >= 0) list[prev] = entry; else list.push(entry);
  }
  renderExports();
  return out.files.length;
}

const monoExplorer = createExplorer($('#tab-explore'), {
  overviewTitle: 'Overview of monophonic samples',
  tableTitle: 'Music metrics',
  metricDefs: METRICS,
  defaultColor: 'scaleFit',
  voicesOf: s => [s.notes],
  primerLen: s => s.primerLen,
  subtitleOf: s => `${s.notes.length} notes`,
  onExport: items => exportItems('monophonic', items),
});

// ---------------------------------------------------------------------------
// P3 — clustering_settings [human specify], [tool assign], cluster view, select,
//      [tool extract] summaries, [tool translate] comparison
// ---------------------------------------------------------------------------
$('#c-method').onchange = e => { state.clusteringSettings.method = e.target.value; };
$('#c-k').onchange = e => { state.clusteringSettings.k = Number(e.target.value); };
$('#run-clustering').onclick = () => {
  const { similarities } = state.analysis || {};
  if (!similarities?.length) return;
  const { method, k } = state.clusteringSettings;
  state.clusterLabels = method === 'kmedoids' ? kMedoids(similarities, k) : agglomerative(similarities, k); // cluster_labels_1
  state.selectedClusters = new Set();
  renderClusters();
};

function resetClusters() {
  state.clusterLabels = null; state.selectedClusters = new Set();
  renderClusters();
}

function toggleCluster(c, additive = true) {
  if (!additive) state.selectedClusters = new Set([c]);
  else if (state.selectedClusters.has(c)) state.selectedClusters.delete(c); else state.selectedClusters.add(c);
  renderClusters();
}

function renderClusters() {
  const svg = $('#cluster-view'); const list = $('#cluster-list');
  const a = state.analysis; const labels = state.clusterLabels;
  if (!a?.samples.length || !labels) {
    svg.innerHTML = ''; list.innerHTML = `<p class="muted">${a?.samples.length ? 'Choose a method and number of clusters, then Cluster.' : 'Generate samples first.'}</p>`;
    $('#cluster-comparison').innerHTML = ''; $('#cluster-table').innerHTML = '';
    return;
  }
  const selIds = new Set(a.samples.filter((_, i) => state.selectedClusters.has(labels[i])).map(s => s.id));
  scatter(svg, {                                                                          // cluster_view_1
    points: a.samples.map((s, i) => ({ id: s.id, x: a.layout[i].x, y: a.layout[i].y, color: CATEGORICAL[labels[i] % 10], title: `${s.id} · cluster ${labels[i] + 1}` })),
    selected: selIds,
    xLabel: 'similarity map', yLabel: '',
    onSelect: (ids, additive) => {
      if (!ids.length) { state.selectedClusters = new Set(); renderClusters(); return; }
      const cs = new Set(ids.map(id => labels[a.samples.findIndex(s => s.id === id)]));
      if (ids.length === 1) toggleCluster([...cs][0], additive || true);
      else { state.selectedClusters = additive ? new Set([...state.selectedClusters, ...cs]) : cs; renderClusters(); }
    },
  });
  const k = Math.max(...labels) + 1;
  list.innerHTML = '';
  for (let c = 0; c < k; c++) {
    const members = a.samples.filter((_, i) => labels[i] === c);
    const div = document.createElement('div');
    div.className = `cluster-chip${state.selectedClusters.has(c) ? ' sel' : ''}`;
    div.innerHTML = `<span class="swatch" style="background:${CATEGORICAL[c % 10]}"></span><strong>Cluster ${c + 1}</strong> <span class="hint">${members.length} samples</span><button class="play" title="Play first member">▶</button>`;
    div.onclick = e => { if (!e.target.classList.contains('play')) toggleCluster(c); };
    div.querySelector('.play').onclick = () => play([members[0].notes]);
    if (members[0]) div.appendChild(pianoRoll([members[0].notes], { width: 260, height: 44 }));
    list.appendChild(div);
  }
  // [tool extract] cluster_summaries_1 -> [tool translate] cluster_comparison_1
  const sel = [...state.selectedClusters].sort((x, y) => x - y);
  const summaries = clusterSummaries(a.metrics, labels, sel, MONO_KEYS);
  const comp = $('#cluster-comparison');
  if (!sel.length) { comp.innerHTML = ''; comp.style.height = '0'; $('#cluster-table').innerHTML = '<p class="muted">Select clusters to compare.</p>'; return; }
  const norm = Object.fromEntries(MONO_KEYS.map(key => {
    const v = a.metrics.map(m => m[key]); const lo = Math.min(...v); const hi = Math.max(...v);
    return [key, x => (x - lo) / (hi - lo || 1)];
  }));
  groupedBars(comp, {
    groups: summaries, keys: MONO_KEYS, labels: METRICS.map(m => m.label),
    value: (g, key) => norm[key](g.mean[key]), raw: (g, key) => g.mean[key].toFixed(2), colorOf: g => CATEGORICAL[g.cluster % 10],
  });
  $('#cluster-table').innerHTML = `<table class="metrics"><tr><th>cluster</th><th>size</th>${METRICS.map(m => `<th>${m.label}</th>`).join('')}</tr>${summaries.map(s => `<tr><td><span class="swatch" style="background:${CATEGORICAL[s.cluster % 10]}"></span>${s.cluster + 1}</td><td>${s.size}</td>${MONO_KEYS.map(key => `<td>${s.mean[key].toFixed(2)}</td>`).join('')}</tr>`).join('')}</table>`;
}

// ---------------------------------------------------------------------------
// P4 — [tool compose] polyphonic samples, extract, match (+ shared voice links), translate,
//      then the same explorer flow
// ---------------------------------------------------------------------------
const POLY_KEYS = POLY_METRICS.map(m => m.key);
const POLY_COMPOSE = { voices: 2, maxPieces: 30 };

const polyRoot = $('#tab-poly');
polyRoot.innerHTML = '<div class="toolbar"><strong>Polyphonic combinations</strong><span class="hint poly-info"></span></div><div class="poly-explorer"></div>';
const polyExplorer = createExplorer(polyRoot.querySelector('.poly-explorer'), {
  overviewTitle: 'Overview of polyphonic samples (lines = shared voice)',
  tableTitle: 'Polyphonic metrics',
  metricDefs: POLY_METRICS,
  defaultColor: 'consonance',
  voicesOf: p => p.voiceNotes,
  subtitleOf: p => p.voiceIds.map((v, i) => `<span style="color:${VOICE_COLORS[i]}">${v}</span>`).join(' + '),
  onExport: items => exportItems('polyphonic', items),
});

function runPolyphony() {
  const samples = activeSamples();
  if (!samples?.length) { renderPolyPlaceholder(); return; }
  if (samples.length < POLY_COMPOSE.voices) { polyRoot.querySelector('.poly-info').textContent = 'Need at least two samples.'; return; }
  const pieces = composePolyphonic(samples, POLY_COMPOSE);                               // polyphonic_samples_1
  const metrics = pieces.map(p => p.metrics);                                            // polyphonic_metrics_1
  const sims = similarityMatrix(metrics, POLY_KEYS, null, (i, j) => 1 - jaccard(pieces[i].voiceIds, pieces[j].voiceIds)); // polyphonic_similarities_1
  const graph = sharedVoiceLinks(pieces);                                                // shared_voice_links_1
  const layout = mdsLayout(sims);                                                        // polyphonic_layout_1
  state.poly = { pieces, metrics, sims, graph, layout };
  polyRoot.querySelector('.poly-info').textContent = `${pieces.length} most consonant ${POLY_COMPOSE.voices}-voice combinations of ${samples.length} samples · ${graph.links.length} shared-voice links`;
  polyExplorer.setData({ items: pieces, metrics, layout, links: graph.links });
}

function renderPolyPlaceholder() {
  polyRoot.querySelector('.poly-info').textContent = activeSamples() ? '' : 'Generate samples first.';
  polyExplorer.setData({ items: [], metrics: [], layout: [] });
}

// ---------------------------------------------------------------------------
// P5 — revised_filters [human specify] -> [tool modify] -> monophonic_samples_3
// ---------------------------------------------------------------------------
const FILTER_KEYS = ['minNotes', 'maxNotes', 'maxLeap', 'minScaleFit', 'maxRepetition', 'low', 'high'];
for (const k of FILTER_KEYS) {
  const v = { ...DEFAULT_FILTERS, minNotes: 6, maxLeap: 12, low: 48, high: 88 }[k];
  $(`#f-${k}`).value = k === 'low' || k === 'high' ? pitchName(v) : v;
}
$('#apply-filters').onclick = () => {
  const set = state.sets.find(s => s.id === state.activeSet);
  if (!set) { $('#filter-status').textContent = 'No active sample set.'; return; }
  const revisedFilters = Object.fromEntries(FILTER_KEYS.map(k => {
    const raw = $(`#f-${k}`).value.trim();
    return [k, k === 'low' || k === 'high' ? (parsePitch(raw) ?? DEFAULT_FILTERS[k]) : Number(raw)];
  }));
  const { kept, removed } = applyFilters(set.samples, revisedFilters);
  const next = addSet({
    label: `${set.label.replace(/ · filtered.*$/, '')} · filtered`,
    version: 'monophonic_samples_3', samples: kept, primer: set.primer, settings: set.settings, filters: revisedFilters, parent: set.id,
  });
  $('#filter-status').innerHTML = `Kept ${kept.length}, removed ${removed.length}.` + (removed.length
    ? `<details><summary>removed</summary><ul>${removed.map(r => `<li>${r.id}: ${r.reasons.join(', ')}</li>`).join('')}</ul></details>` : '')
    + ' Earlier versions stay in Sample sets.';
  activateSet(next.id);
};

// ---------------------------------------------------------------------------
// Exports + P6 — [human select] exported sample as primer_2
// ---------------------------------------------------------------------------
function renderExports() {
  const mono = $('#export-mono'); mono.innerHTML = state.exported.mono.length ? '' : '<p class="muted">Mark samples in Explore and export them.</p>';
  for (const { item, url } of state.exported.mono) {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<div class="card-head"><strong>${item.id}</strong><span class="grow"></span><button class="play">▶</button><a href="${url}" download>MIDI</a> <button class="primary use">Use as primer</button></div>`;
    card.appendChild(pianoRoll([item.notes], { highlightFrom: item.primerLen }));
    card.insertAdjacentHTML('beforeend', `<code class="notation">${esc(item.text)}</code>`);
    card.querySelector('.play').onclick = () => play([item.notes]);
    card.querySelector('.use').onclick = () => {
      setPrimer(item.text, item.id);                                                     // primer_2
      if (state.samplingSettings) fillSamplingSettings(state.samplingSettings);
      $('#gen').scrollIntoView({ behavior: 'smooth' });
      $('#gen').classList.add('flash'); setTimeout(() => $('#gen').classList.remove('flash'), 1200);
    };
    mono.appendChild(card);
  }
  const poly = $('#export-poly'); poly.innerHTML = state.exported.poly.length ? '' : '<p class="muted">Mark combinations in Polyphony and export them.</p>';
  for (const { item, url } of state.exported.poly) {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<div class="card-head"><strong>${item.id}</strong> <span class="hint">${item.voiceIds.join(' + ')}</span><span class="grow"></span><button class="play">▶</button><a href="${url}" download>MIDI</a></div>`;
    card.appendChild(pianoRoll(item.voiceNotes));
    card.querySelector('.play').onclick = () => play(item.voiceNotes);
    poly.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// Tabs + init
// ---------------------------------------------------------------------------
let currentTab = 'explore';
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  currentTab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === `tab-${currentTab}`));
  if (currentTab === 'poly' && !state.poly && activeSamples()) runPolyphony();
  if (currentTab === 'explore') monoExplorer.refresh();
  if (currentTab === 'clusters') renderClusters();
  if (currentTab === 'poly') polyExplorer.refresh();
});

(async function init() {
  setPrimer(state.primer, null);
  presetSel.value = 'Rising arch';
  let defaults = { count: 12, steps: 32, temperature: 1, low: 55, high: 84, key: 'any' };
  try { defaults = (await (await fetch('/api/defaults')).json()).settings; } catch { /* offline defaults */ }
  fillSamplingSettings(defaults);
  renderSets(); renderClusters(); renderExports(); renderPolyPlaceholder();
  monoExplorer.setData({ items: [], metrics: [], layout: [] });
}());
