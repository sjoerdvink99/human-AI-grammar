// Process 2 (and the per-player tuning steps P3.7–P3.13 of process 3).
//   representatives_1 -[human select]-> selected_player_1
//   -[tool_3 match]-> candidate_pools_1*            (POST /api/match)
//   -[human specify]-> ratio_settings_1             (sliders)
//   -[tool_3 select]->[tool_3 compose]->[model_3 evaluate]->[tool_3 select]->[tool_4 evaluate]  (POST /api/run)
//   -[human modify]-> back to candidate_pools_1 + ratio_settings_1   (adjust & run again; rounds kept)
import { store, emit, api, CHANNELS, CH_COLOR, TIER_COLOR, avatar, fmt, topMode, showTip, hideTip, playerTip } from './store.js';
import { refreshReferences } from './propagation.js';

const d3 = window.d3;
const TIERS = ['high', 'mid', 'low'];

export async function selectPlayer(playerId, mode = 'representative') {
  store.tuning = { mode, playerId, loading: true, rounds: [] };
  emit('tuning');
  try {
    const { candidatePools, defaultRatios } = await api('/api/match', { playerId });
    store.tuning = { mode, playerId, candidatePools, ratioSettings: structuredClone(defaultRatios), rounds: [], running: false };
  } catch (e) {
    store.tuning = { mode, playerId, error: e.message, rounds: [] };
  }
  emit('tuning');
}

function norm(obj, keys) {
  const s = keys.reduce((a, k) => a + Number(obj[k] || 0), 0);
  return Object.fromEntries(keys.map((k) => [k, s ? obj[k] / s : 1 / keys.length]));
}

export function renderChips() {
  const el = document.getElementById('rep-chips');
  const refs = new Set(store.referenceRatios.map((r) => r.playerId));
  const t = store.tuning;
  const reps = [...store.representatives];
  const chip = (id, cls) =>
    `<span class="chip ${cls} ${t?.playerId === id ? 'active' : ''}" data-id="${id}" data-mode="${cls.includes('uncertain') ? 'uncertain' : 'representative'}">${avatar(id)}${id}${refs.has(id) ? ' <span class="tick" title="accepted as reference">✓</span>' : ''}</span>`;
  let html = reps.length ? `<div class="hint">Representatives — pick one to tune:</div><div class="chips">${reps.map((id) => chip(id, '')).join('')}</div>` : '';
  if (t?.mode === 'uncertain') html += `<div class="hint">Uncertain player from active learning:</div><div class="chips">${chip(t.playerId, 'uncertain')}</div>`;
  el.innerHTML = html;
  el.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => selectPlayer(c.dataset.id, c.dataset.mode)));
}

export function renderTuning() {
  renderChips();
  const el = document.getElementById('tune-body');
  const t = store.tuning;
  if (!t) {
    el.className = 'empty';
    el.innerHTML = 'Choose representatives in panel 1 (☆), then pick one here.';
    return;
  }
  el.className = '';
  if (t.loading) {
    el.innerHTML = `<span class="spinner"></span> Retrieving candidate pools for ${t.playerId}…`;
    return;
  }
  if (t.error) {
    el.innerHTML = `<div class="notice">${t.error}</div>`;
    return;
  }
  const p = store.byId.get(t.playerId);
  const r = t.ratioSettings;
  const fusionN = norm(r.fusion, CHANNELS);
  const last = t.rounds.at(-1);
  const sampled = new Set(last ? last.result.sampledPools.flatMap((s) => s.ids) : []);
  const recIds = new Set(last ? last.result.recommendations.map((x) => x.id) : []);

  el.innerHTML = `
    <div class="player-card">${avatar(p.id, 'av-lg')}
      <div><b>${p.id}</b> ${t.mode === 'uncertain' ? '<span class="badge" style="background:#fdecec;color:#d64545">uncertain player</span>' : '<span class="badge">representative</span>'}
      <div class="facts"><span>favourite</span>${topMode(p)}<span>region</span>${p.region}<span>level</span>${p.level}<span>age</span>${p.age_band}
      <span>friends</span>${p.friends}<span>win rate</span>${fmt(p.win_rate)}<span>sessions</span>${p.sessions}<span>spend</span>${p.spend_tier}</div></div>
    </div>
    <h3>Candidate pools by preference channel <small>— tick = candidate at its similarity; small ● sampled, large orange ● recommended</small></h3>
    <div class="channels">${CHANNELS.map((c) => channelPanel(c, t, fusionN, sampled, recIds)).join('')}</div>
    <div class="run-row">
      <label>fused pool size <input type="number" id="r-total" min="10" max="80" value="${r.total}" style="width:52px"></label>
      <label>top-K <input type="number" id="r-topk" min="3" max="20" value="${r.topK}" style="width:44px"></label>
      <button id="run-btn" class="primary" ${t.running ? 'disabled' : ''}>${t.running ? '<span class="spinner"></span> Ranking…' : t.rounds.length ? 'Run again with these ratios' : 'Run ranking'}</button>
      ${last ? `<button id="accept-btn">${t.mode === 'uncertain' ? 'Assign as reference' : 'Accept as reference ratios'}</button>` : ''}
    </div>
    <div id="tune-results"></div>`;

  // channel pool strips
  for (const c of CHANNELS) drawStrip(c, t, sampled, recIds);
  // sliders (human specify / modify)
  el.querySelectorAll('input[type=range]').forEach((inp) =>
    inp.addEventListener('input', () => {
      const { ch, kind } = inp.dataset;
      const v = Number(inp.value) / 100;
      if (kind === 'fusion') r.fusion[ch] = v;
      else r.tiers[ch][kind] = v;
      updateSliderLabels();
    }),
  );
  el.querySelector('#r-total').addEventListener('change', (e) => (r.total = Number(e.target.value)));
  el.querySelector('#r-topk').addEventListener('change', (e) => (r.topK = Number(e.target.value)));
  el.querySelector('#run-btn').addEventListener('click', runRound);
  el.querySelector('#accept-btn')?.addEventListener('click', acceptReference);
  renderResults();
}

function channelPanel(c, t, fusionN, sampled, recIds) {
  const tiers = norm(t.ratioSettings.tiers[c], TIERS);
  const pool = t.candidatePools.find((x) => x.channel === c);
  const nSampled = pool.candidates.filter((x) => sampled.has(x.id)).length;
  const nRec = pool.candidates.filter((x) => recIds.has(x.id)).length;
  return `<div class="channel" style="--c:${CH_COLOR[c]}">
    <header>${c}<small>${pool.candidates.length} candidates${sampled.size ? ` · ${nSampled} sampled · ${nRec} recommended` : ''}</small></header>
    <svg class="strip" data-ch="${c}" width="100%" height="46"></svg>
    <div class="slider-row fusion-row"><span>fusion</span><input type="range" min="0" max="100" value="${Math.round(t.ratioSettings.fusion[c] * 100)}" data-ch="${c}" data-kind="fusion"><output data-out="fusion-${c}">${Math.round(fusionN[c] * 100)}%</output></div>
    ${TIERS.map(
      (k) => `<div class="slider-row"><span><i style="display:inline-block;width:8px;height:8px;background:${TIER_COLOR[k]}"></i> ${k} sim</span><input type="range" min="0" max="100" value="${Math.round(t.ratioSettings.tiers[c][k] * 100)}" data-ch="${c}" data-kind="${k}"><output data-out="${k}-${c}">${Math.round(tiers[k] * 100)}%</output></div>`,
    ).join('')}
  </div>`;
}

function updateSliderLabels() {
  const r = store.tuning.ratioSettings;
  const f = norm(r.fusion, CHANNELS);
  for (const c of CHANNELS) {
    document.querySelector(`[data-out="fusion-${c}"]`).textContent = `${Math.round(f[c] * 100)}%`;
    const tn = norm(r.tiers[c], TIERS);
    for (const k of TIERS) document.querySelector(`[data-out="${k}-${c}"]`).textContent = `${Math.round(tn[k] * 100)}%`;
  }
}

function drawStrip(c, t, sampled, recIds) {
  const svg = d3.select(`svg.strip[data-ch="${c}"]`);
  const W = svg.node().clientWidth || 200;
  const pool = t.candidatePools.find((x) => x.channel === c).candidates;
  const x = d3.scaleLinear().domain(d3.extent(pool, (d) => d.similarity)).range([4, W - 4]);
  svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', 17).attr('y2', 17).attr('stroke', '#eee');
  svg
    .selectAll('rect')
    .data(pool)
    .join('rect')
    .attr('x', (d) => x(d.similarity) - 1)
    .attr('y', 9)
    .attr('width', 2)
    .attr('height', 16)
    .attr('fill', (d) => TIER_COLOR[d.tier]);
  svg
    .selectAll('circle')
    .data(pool.filter((d) => sampled.has(d.id)))
    .join('circle')
    .attr('cx', (d) => x(d.similarity))
    .attr('cy', (d) => (recIds.has(d.id) ? 5 : 31))
    .attr('r', (d) => (recIds.has(d.id) ? 4 : 2.5))
    .attr('fill', (d) => (recIds.has(d.id) ? '#e07b39' : CH_COLOR[c]))
    .on('mousemove', (e, d) => showTip(e, `${playerTip(store.byId.get(d.id))}<br>${c} similarity ${fmt(d.similarity)} (${d.tier}, rank ${d.rank + 1})`))
    .on('mouseleave', hideTip);
  svg.append('text').attr('x', 2).attr("y", 44).text('diverse');
  svg.append('text').attr('x', W - 2).attr("y", 44).attr('text-anchor', 'end').text('similar');
}

async function runRound() {
  const t = store.tuning;
  t.running = true;
  renderTuning();
  try {
    const result = await api('/api/run', { playerId: t.playerId, ratioSettings: t.ratioSettings });
    t.ratioSettings = structuredClone(result.ratioSettings);
    t.rounds.push({ n: t.rounds.length + 1, ratioSettings: structuredClone(result.ratioSettings), result });
  } catch (e) {
    alert(`Run failed: ${e.message}`);
  }
  t.running = false;
  renderTuning();
}

async function acceptReference() {
  const t = store.tuning;
  const last = t.rounds.at(-1);
  await api('/api/references', { playerId: t.playerId, ratioSettings: last.ratioSettings, sdMetrics: last.result.sdMetrics, origin: t.mode });
  await refreshReferences();
}

function renderResults() {
  const t = store.tuning;
  const el = document.getElementById('tune-results');
  const last = t.rounds.at(-1);
  if (!last) {
    el.innerHTML = '<div class="hint">Set the sampling proportions within each channel and the fusion proportions across channels, then run ranking.</div>';
    return;
  }
  const prev = t.rounds.at(-2)?.result.sdMetrics;
  const m = last.result.sdMetrics;
  const model = last.result.model;
  const bar = (label, key, color) =>
    `<span>${label}</span><div class="bar"><div style="width:${m[key] * 100}%;background:${color}"></div>${prev ? `<div class="prev" style="left:${prev[key] * 100}%" title="previous round"></div>` : ''}</div><span>${fmt(m[key])}</span>`;
  el.innerHTML = `
    <div class="grid2">
      <div>
        <h3>Similarity–diversity metrics <small>round ${last.n}</small></h3>
        <div class="metric-bars">
          ${bar('similarity', 'similarity', 'var(--sim)')}
          ${bar('diversity', 'diversity', 'var(--div)')}
          ${bar('channel coverage', 'channelCoverage', '#888')}
          ${bar('novelty (mid/low)', 'novelty', '#aaa')}
          ${CHANNELS.map((c) => `<span style="color:${CH_COLOR[c]}">${c} sim</span><div class="bar"><div style="width:${m.perChannelSimilarity[c] * 100}%;background:${CH_COLOR[c]}"></div></div><span>${fmt(m.perChannelSimilarity[c])}</span>`).join('')}
        </div>
        <div class="hint">▏= previous round · regions among recs: ${m.regionSpread}</div>
      </div>
      <div>
        <h3>Rounds <small>click a round to restore its ratios</small></h3>
        <svg id="round-history" width="100%" height="170"></svg>
      </div>
    </div>
    <h3>Recommendations <small>ranked by model_3 <span class="badge ${model.provider}">${model.provider}</span>${model.fallbackReason ? ` <span class="notice" title="${model.fallbackReason.replace(/"/g, "'")}">fallback used</span>` : ''}</small></h3>
    <table><thead><tr><th>#</th><th></th><th>player</th><th>score</th><th>via channel/tier</th><th>channel sims</th><th>why</th></tr></thead><tbody>
    ${last.result.recommendations
      .map(
        (r, i) => `<tr class="clickable" data-id="${r.id}"><td>${i + 1}</td><td>${avatar(r.id)}</td><td>${r.id}<br><small>${r.profile.region} · ${r.profile.top_mode}</small></td><td>${fmt(r.score)}</td>
        <td>${r.sources.map((s) => `<span class="src" style="background:${CH_COLOR[s.channel]};opacity:${s.tier === 'high' ? 1 : s.tier === 'mid' ? 0.7 : 0.45}">${s.channel[0].toUpperCase()}·${s.tier}</span>`).join('')}</td>
        <td><span class="simbars">${CHANNELS.map((c) => `<i style="height:${r.sims[c] * 16}px;background:${CH_COLOR[c]}" title="${c} ${fmt(r.sims[c])}"></i>`).join('')}</span></td><td><small>${r.reason || ''}</small></td></tr>`,
      )
      .join('')}
    </tbody></table>`;
  el.querySelectorAll('tr.clickable').forEach((tr) => {
    tr.addEventListener('mousemove', (e) => showTip(e, playerTip(store.byId.get(tr.dataset.id))));
    tr.addEventListener('mouseleave', hideTip);
  });
  drawHistory();
}

function drawHistory() {
  const t = store.tuning;
  const svg = d3.select('#round-history');
  const W = svg.node().clientWidth || 220;
  const H = 170;
  const pts = t.rounds.map((r) => ({ n: r.n, s: r.result.sdMetrics.similarity, d: r.result.sdMetrics.diversity }));
  const x = d3.scaleLinear().domain(d3.extent([...pts.map((p) => p.s), 0.4, 0.7])).nice().range([30, W - 8]);
  const y = d3.scaleLinear().domain(d3.extent([...pts.map((p) => p.d), 0.3, 0.6])).nice().range([H - 22, 8]);
  svg.append('g').attr('transform', `translate(0,${H - 22})`).call(d3.axisBottom(x).ticks(4));
  svg.append('g').attr('transform', 'translate(30,0)').call(d3.axisLeft(y).ticks(4));
  svg.append('text').attr('x', W - 8).attr('y', H - 26).attr('text-anchor', 'end').text('similarity →');
  svg.append('text').attr('x', 34).attr('y', 12).text('↑ diversity');
  svg.append('path').datum(pts).attr('fill', 'none').attr('stroke', '#bbb').attr('d', d3.line((p) => x(p.s), (p) => y(p.d)));
  const g = svg.selectAll('g.r').data(pts).join('g').attr('class', 'r').attr('transform', (p) => `translate(${x(p.s)},${y(p.d)})`).style('cursor', 'pointer');
  g.append('circle').attr('r', 8).attr('fill', (p) => (p.n === pts.length ? '#2f6fde' : '#fff')).attr('stroke', '#2f6fde');
  g.append('text').attr('text-anchor', 'middle').attr('dy', 3).style('fill', (p) => (p.n === pts.length ? '#fff' : '#2f6fde')).text((p) => p.n);
  g.on('click', (e, p) => {
    t.ratioSettings = structuredClone(t.rounds[p.n - 1].ratioSettings);
    renderTuning();
  });
}
