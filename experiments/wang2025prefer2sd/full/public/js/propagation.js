// Process 3 (Propagate and Refine Group Preference Ratios).
//   selected_player_1 + ratio_settings_1 + sd_metrics_1 -[human assign]-> reference_ratios_1   (Accept button in panel 2)
//   -[model_4 assign]->[tool_3 execute]->[model_5 select]->[tool_4 evaluate]                    (POST /api/propagate)
//   uncertain_players_1 -[human select]-> uncertain_player_1 -> tuning in panel 2 (P3.7–3.13)
//   -[human assign]-> back to player_group_1 + reference_ratios_1  ("Assign as reference", then propagate again)
import { store, emit, api, CHANNELS, CH_COLOR, avatar, fmt, showTip, hideTip, playerTip } from './store.js';

const d3 = window.d3;
let selectPlayerFn = null;
export function setSelectPlayer(fn) {
  selectPlayerFn = fn;
}

export async function refreshReferences() {
  const { referenceRatios, rounds } = await api('/api/references');
  store.referenceRatios = referenceRatios;
  store.propagationRounds = rounds;
  emit('references');
}

export function initPropagation() {
  document.getElementById('propagate-btn').addEventListener('click', propagate);
}

async function propagate() {
  const btn = document.getElementById('propagate-btn');
  const status = document.getElementById('prop-status');
  btn.disabled = true;
  status.innerHTML = '<span class="spinner"></span> model_4 propagating → tool_3 executing → model_5 selecting…';
  try {
    const round = await api('/api/propagate', { playerGroup: [...store.playerGroup] });
    store.propagationRounds.push(round);
    store.uncertainIds = new Set(round.uncertainPlayers.map((u) => u.id));
    status.textContent = '';
    emit('propagation');
  } catch (e) {
    status.innerHTML = `<span class="notice">${e.message}</span>`;
  }
  btn.disabled = false;
}

const stacked = (fusion) => `<div class="stacked">${CHANNELS.map((c) => `<div style="width:${fusion[c] * 100}%;background:${CH_COLOR[c]}" title="${c} ${Math.round(fusion[c] * 100)}%"></div>`).join('')}</div>`;

export function renderReferences() {
  const el = document.getElementById('ref-table');
  if (!store.referenceRatios.length) {
    el.innerHTML = '<div class="hint">Tune a representative in panel 2 and press “Accept as reference ratios”.</div>';
    return;
  }
  el.innerHTML = `<table><thead><tr><th></th><th>player</th><th>fusion (${CHANNELS.map((c) => `<span style="color:${CH_COLOR[c]}">${c[0].toUpperCase()}</span>`).join('')})</th><th>sim</th><th>div</th><th></th></tr></thead><tbody>
  ${store.referenceRatios
    .map(
      (r) => `<tr><td>${avatar(r.playerId)}</td><td>${r.playerId}${r.origin === 'uncertain' ? ' <span class="badge" style="color:#d64545">from AL</span>' : ''}</td><td>${stacked(r.ratios.fusion)}</td><td>${fmt(r.sdMetrics?.similarity)}</td><td>${fmt(r.sdMetrics?.diversity)}</td>
      <td><button class="ghost" data-del="${r.playerId}" title="remove reference">✕</button></td></tr>`,
    )
    .join('')}</tbody></table>`;
  el.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api(`/api/references/${b.dataset.del}`, null, 'DELETE');
      await refreshReferences();
    }),
  );
}

export function renderPropagation() {
  const el = document.getElementById('prop-body');
  const rounds = store.propagationRounds;
  const round = rounds.at(-1);
  document.getElementById('propagate-btn').textContent = rounds.length ? 'Propagate again' : 'Propagate to group';
  if (!round) {
    el.innerHTML = '<div class="hint" style="margin-top:8px">Propagation extends reference ratios to every other player of the selected group, recommends for all of them, and asks active learning which players are most uncertain.</div>';
    return;
  }
  const badge = (m) => `<span class="badge ${m.provider}">${m.provider}</span>${m.fallbackReason ? `<span class="notice" title="${m.fallbackReason.replace(/"/g, "'")}"> fallback</span>` : ''}`;
  const gm = round.groupMetrics;
  el.innerHTML = `
    <h3>Group metrics <small>round ${round.round} · ${round.playerGroup.length} players · ${round.referenceIds.length} references</small></h3>
    <div class="metric-bars">
      <span>mean similarity</span><div class="bar"><div style="width:${gm.meanSimilarity * 100}%;background:var(--sim)"></div>${rounds.length > 1 ? `<div class="prev" style="left:${rounds.at(-2).groupMetrics.meanSimilarity * 100}%"></div>` : ''}</div><span>${fmt(gm.meanSimilarity)}</span>
      <span>mean diversity</span><div class="bar"><div style="width:${gm.meanDiversity * 100}%;background:var(--div)"></div>${rounds.length > 1 ? `<div class="prev" style="left:${rounds.at(-2).groupMetrics.meanDiversity * 100}%"></div>` : ''}</div><span>${fmt(gm.meanDiversity)}</span>
      <span>mean coverage</span><div class="bar"><div style="width:${gm.meanCoverage * 100}%;background:#888"></div></div><span>${fmt(gm.meanCoverage)}</span>
    </div>
    <h3>Uncertain players <small>model_5 ${badge(round.models.model_5)} — click to examine &amp; adjust</small></h3>
    <ul class="uncertain-list">${round.uncertainPlayers
      .map((u) => `<li data-id="${u.id}">${avatar(u.id)}<div><b>${u.id}</b> uncertainty ${fmt(u.uncertainty)}<div class="why">${u.reason}</div></div></li>`)
      .join('') || '<li class="hint">none — every group member is a reference</li>'}</ul>
    <h3>Propagated ratios <small>model_4 ${badge(round.models.model_4)} · x = similarity, y = diversity, colour = confidence</small></h3>
    <svg id="group-scatter" width="100%" height="200"></svg>
    <div class="table-wrap" style="max-height:220px"><table><thead><tr><th>player</th><th>fusion</th><th>conf.</th><th>closest ref</th></tr></thead><tbody>
    ${round.propagated
      .map((p) => {
        const conf = round.confidences.find((c) => c.id === p.id).confidence;
        const best = Object.entries(p.weights).sort((a, b) => b[1] - a[1])[0];
        return `<tr class="clickable" data-id="${p.id}"><td>${p.id}${store.uncertainIds.has(p.id) ? ' <span style="color:#d64545">●</span>' : ''}</td><td>${stacked(p.ratios.fusion)}</td><td>${fmt(conf)}</td><td>${best[0]} (${Math.round(best[1] * 100)}%)</td></tr>`;
      })
      .join('')}</tbody></table></div>
    ${rounds.length > 1 ? `<h3>Rounds</h3><svg id="round-trend" width="100%" height="110"></svg>` : ''}`;
  el.querySelectorAll('[data-id]').forEach((li) =>
    li.addEventListener('click', () => {
      if (selectPlayerFn) selectPlayerFn(li.dataset.id, 'uncertain');
    }),
  );
  drawGroupScatter(round);
  if (rounds.length > 1) drawTrend(rounds);
}

function drawGroupScatter(round) {
  const svg = d3.select('#group-scatter');
  const W = svg.node().clientWidth || 300;
  const H = 200;
  const conf = new Map(round.confidences.map((c) => [c.id, c.confidence]));
  const refs = new Set(round.referenceIds);
  const pts = round.groupMetrics.perPlayer;
  const x = d3.scaleLinear().domain(d3.extent(pts, (p) => p.similarity)).nice().range([32, W - 8]);
  const y = d3.scaleLinear().domain(d3.extent(pts, (p) => p.diversity)).nice().range([H - 20, 8]);
  svg.append('g').attr('transform', `translate(0,${H - 20})`).call(d3.axisBottom(x).ticks(5));
  svg.append('g').attr('transform', 'translate(32,0)').call(d3.axisLeft(y).ticks(4));
  const color = d3.scaleSequential(d3.interpolateRdYlGn).domain([0, 1]);
  svg
    .selectAll('circle')
    .data(pts)
    .join('circle')
    .attr('cx', (p) => x(p.similarity))
    .attr('cy', (p) => y(p.diversity))
    .attr('r', (p) => (refs.has(p.playerId) ? 6 : 4.5))
    .attr('fill', (p) => (refs.has(p.playerId) ? '#c9a227' : color(conf.get(p.playerId) ?? 1)))
    .attr('stroke', (p) => (store.uncertainIds.has(p.playerId) ? '#000' : '#fff'))
    .attr('stroke-width', (p) => (store.uncertainIds.has(p.playerId) ? 2 : 1))
    .style('cursor', 'pointer')
    .on('mousemove', (e, p) =>
      showTip(e, `${playerTip(store.byId.get(p.playerId))}<br>${refs.has(p.playerId) ? '<b>reference</b>' : `confidence ${fmt(conf.get(p.playerId))}`}<br>sim ${fmt(p.similarity)} · div ${fmt(p.diversity)}`),
    )
    .on('mouseleave', hideTip)
    .on('click', (e, p) => selectPlayerFn && selectPlayerFn(p.playerId, refs.has(p.playerId) ? 'representative' : 'uncertain'));
}

function drawTrend(rounds) {
  const svg = d3.select('#round-trend');
  const W = svg.node().clientWidth || 300;
  const H = 110;
  const x = d3.scalePoint().domain(rounds.map((r) => r.round)).range([32, W - 10]);
  const vals = rounds.flatMap((r) => [r.groupMetrics.meanSimilarity, r.groupMetrics.meanDiversity]);
  const y = d3.scaleLinear().domain(d3.extent(vals)).nice().range([H - 20, 8]);
  svg.append('g').attr('transform', `translate(0,${H - 20})`).call(d3.axisBottom(x));
  svg.append('g').attr('transform', 'translate(32,0)').call(d3.axisLeft(y).ticks(3));
  for (const [key, c] of [['meanSimilarity', '#2f6fde'], ['meanDiversity', '#e07b39']]) {
    svg.append('path').datum(rounds).attr('fill', 'none').attr('stroke', c).attr('stroke-width', 2).attr('d', d3.line((r) => x(r.round), (r) => y(r.groupMetrics[key])));
    svg.selectAll(null).data(rounds).join('circle').attr('cx', (r) => x(r.round)).attr('cy', (r) => y(r.groupMetrics[key])).attr('r', 3).attr('fill', c);
  }
}
