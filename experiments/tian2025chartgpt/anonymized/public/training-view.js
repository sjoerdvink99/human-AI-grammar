// Training: process 5 (generate training data with model_2) and process 6 (train model_1).
import { api, el, $ } from './util.js';
import { renderChart } from './render.js';

const T = {
  seeds: [],          // r17*
  chosen: new Set(),  // r18*
  round1: [],         // r20*
  round2: [],         // r22*
  merged: [],         // r23*
  verdicts: {},       // r24*: id -> 'accept' | 'reject'
};

export async function refreshModelBadge() {
  const m = await api('/api/model');
  $('#model-badge').textContent = `model_1: ${m.trainedAt ? `trained ${new Date(m.trainedAt).toLocaleString()} · ${m.examples} examples` : 'base (untrained)'}`;
}

function err(where, e) {
  where.replaceChildren(el('div.error', {}, e.message));
}

function setPhase(phase) {
  // Enable cards in the order of process 5.
  $('#feedback-card').classList.toggle('disabled', phase < 2);
  $('#review-card').classList.toggle('disabled', phase < 3);
}

async function loadSeeds() {
  T.seeds = await api('/api/training/seeds');
  const grid = $('#seed-grid');
  const nodes = T.seeds.map((s) => {
    const vis = el('div.vis');
    const node = el('div.seed', { onclick: () => { T.chosen.has(s.id) ? T.chosen.delete(s.id) : T.chosen.add(s.id); drawSeedState(); } },
      vis, el('div', {}, `${s.id} · ${s.table.split(':')[1]}`));
    node.dataset.id = s.id;
    return [node, vis, s];
  });
  grid.replaceChildren(...nodes.map(([n]) => n));
  drawSeedState();
  for (const [, vis, s] of nodes) renderChart(vis, s.spec, { height: 70, width: 100 });
}

function drawSeedState() {
  document.querySelectorAll('.seed').forEach((n) => n.classList.toggle('on', T.chosen.has(n.dataset.id)));
  $('#seed-count').textContent = `${T.chosen.size} selected`;
}

const genRow = (it, extra) => el('div.gen', {}, el('span.src', {}, `${it.seedId} · r${it.round}`), el('span.q', {}, it.query), extra || '');

// model_2 generate~ (round 1: r18 + r19 -> r20, round 2: r18 + r19_2 -> r22)
async function generate(round) {
  const out = round === 1 ? $('#gen-1-out') : $('#review-list');
  const btn = round === 1 ? $('#gen-1') : $('#gen-2');
  btn.disabled = true;
  out.replaceChildren(el('div.note', {}, `model_2 is generating requests for ${T.chosen.size} charts…`));
  try {
    const { items } = await api('/api/training/generate', { seedIds: [...T.chosen], instruction: $('#gen-instruction').value, round });
    if (round === 1) {
      T.round1 = items;
      out.replaceChildren(el('div.note', {}, `${items.length} requests (r20). Review them and give feedback below.`), ...items.map((it) => genRow(it)));
      setPhase(2);
    } else {
      T.round2 = items;
      // tool_1 compose: r20 + r22 -> r23
      const { items: merged } = await api('/api/training/merge', { a: T.round1, b: T.round2 });
      T.merged = merged;
      T.verdicts = Object.fromEntries(merged.map((m) => [m.id, 'accept']));
      drawReview();
      setPhase(3);
    }
  } catch (e) { err(out, e); } finally { btn.disabled = false; }
}

// human_1 evaluate: r23 -> r24 (accept / reject per item)
function drawReview() {
  $('#review-list').replaceChildren(...T.merged.map((it) => {
    const v = T.verdicts[it.id];
    const set = (x) => { T.verdicts[it.id] = x; drawReview(); };
    const row = genRow(it, el('span.verdict', {},
      el(`button.acc${v === 'accept' ? '.on' : ''}`, { onclick: () => set('accept') }, '✓'),
      el(`button.rej${v === 'reject' ? '.on' : ''}`, { onclick: () => set('reject') }, '✕')));
    if (v === 'reject') row.classList.add('rejected');
    return row;
  }));
  const acc = Object.values(T.verdicts).filter((v) => v === 'accept').length;
  $('#review-count').textContent = `${acc} accepted · ${T.merged.length - acc} rejected`;
}

async function loadTrainingSet() {
  const set = await api('/api/training/set');
  $('#trainset-info').textContent = `${set.length} records`;
  $('#trainset-list').replaceChildren(...set.slice(-60).reverse().map((r) => el('div.gen', {}, el('span.src', {}, `${r.source} · ${r.table.split(':')[1]}`), el('span.q', {}, r.query))));
}

async function train() {
  const out = $('#train-out');
  $('#train-btn').disabled = true;
  out.replaceChildren(el('div.note', {}, 'Training…'));
  try {
    await saveConfig();
    const { counts, model } = await api('/api/training/train', {});
    const pipeline = [['r26 records', counts.r26], ['r29 step examples', counts.r29], ['r30 pairs', counts.r30], ['r31 selected', counts.r31]];
    const max = Math.max(1, ...pipeline.map(([, n]) => n));
    const stepMax = Math.max(1, ...Object.values(model.perStep));
    out.replaceChildren(
      el('div.bars', {}, ...pipeline.flatMap(([k, n]) => [el('span', {}, k), el('div.bar', { style: `width:${(100 * n) / max}%` }), el('span', {}, n)])),
      el('p.note', {}, `${counts.holdoutRecords} records held out. r2 = ${model.version}, vocabulary ${model.vocabulary}.`),
      el('h3', {}, 'Examples per step in r2'),
      el('div.bars', {}, ...Object.entries(model.perStep).flatMap(([k, n]) => [el('span', {}, k), el('div.bar', { style: `width:${(100 * n) / stepMax}%` }), el('span', {}, n)])));
    refreshModelBadge();
  } catch (e) { err(out, e); } finally { $('#train-btn').disabled = false; }
}

async function saveConfig() {
  await api('/api/training/config', { text: $('#train-config').value }, 'PUT');
  $('#config-status').textContent = 'saved';
}

export async function initTraining() {
  $('#gen-instruction').value = (await api('/api/training/default-instruction')).instruction;
  $('#train-config').value = (await api('/api/training/config')).text;
  setPhase(1);
  $('#seed-all').onclick = () => { T.seeds.forEach((s) => T.chosen.add(s.id)); drawSeedState(); };
  $('#seed-none').onclick = () => { T.chosen.clear(); drawSeedState(); };
  $('#gen-1').onclick = () => (T.chosen.size ? generate(1) : err($('#gen-1-out'), new Error('Select seed charts first.')));
  // human_1 modify: r19 + r21 -> r19_2 (the developer edits the instruction; this button only helps)
  $('#fold-feedback').onclick = () => {
    const fb = $('#gen-feedback').value.trim();
    if (fb) $('#gen-instruction').value += `\n\nRevision based on review: ${fb}`;
    $('#gen-instruction').focus();
  };
  $('#gen-2').onclick = () => generate(2);
  $('#acc-all').onclick = () => { T.merged.forEach((m) => (T.verdicts[m.id] = 'accept')); drawReview(); };
  $('#rej-all').onclick = () => { T.merged.forEach((m) => (T.verdicts[m.id] = 'reject')); drawReview(); };
  // human_1 select: r23 + r24 -> r25 ; tool_1 compose: r18 + r25 -> r26
  $('#keep-accepted').onclick = async () => {
    const accepted = T.merged.filter((m) => T.verdicts[m.id] === 'accept');
    try {
      await api('/api/training/compose', { accepted });
      await loadTrainingSet();
      $('#review-count').textContent = `${accepted.length} added to the training set`;
    } catch (e) { err($('#review-list'), e); }
  };
  $('#save-config').onclick = () => saveConfig().catch((e) => ($('#config-status').textContent = e.message));
  $('#train-btn').onclick = train;
  await Promise.all([loadSeeds(), loadTrainingSet()]);
}
