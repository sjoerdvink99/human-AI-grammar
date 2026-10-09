// Main view. Section comments name the design step each piece implements.
import { api, post, h, barChart, fmt3, metricComparison, overlayUrl, imageUrl, gridHeat, refreshImages } from './common.js';

let S = null;                       // server state (all representations)
const ui = {
  picked: new Set(),                // r16 selection visual*
  boxes: {},                        // r17 instruction spatial*: file -> [{x,y,w,h}]
  approveMode: false,
  approved: new Set(),              // r22 selection visual*
  editSetup: false,
};
const $ = id => document.getElementById(id);

async function load() { S = await api('/api/state'); render(); }

async function run(msg, fn) {
  $('busy').hidden = false; $('busy-msg').textContent = msg; $('error').hidden = true;
  document.querySelectorAll('button').forEach(b => (b.disabled = true));
  try { S = await fn(); refreshImages(); }
  catch (e) { $('error').hidden = false; $('error').textContent = e.message; }
  finally { $('busy').hidden = true; render(); }
}

const round = () => (S.rounds.length ? S.rounds[S.rounds.length - 1] : null);

function render() {
  renderSteps(); renderData(); renderSetup(); renderRound(); renderHistory();
}

function renderSteps() {
  const r = round();
  const steps = [
    ['1 Data', S.metadata.length > 0],
    ['2 Setup & train', !!S.splits],
    ['3 Diagnose', !!r?.predictions],
    ['4 Annotate', !!r && Object.keys(r.annotations || {}).length > 0],
    ['5 Evaluate', !!r?.metrics],
  ];
  $('steps').replaceChildren(...steps.map(([t, done]) => h('span', { class: 'step' + (done ? ' done' : '') }, t)));
}

// ---------------------------------------------------------------- Process 1: r1 + r2, [tool extract] -> r3, [tool translate] -> r4
function renderData() {
  const sec = $('sec-data');
  const imgIn = h('input', { type: 'file', multiple: true, accept: 'image/*', id: 'in-images' });
  const csvIn = h('input', { type: 'file', accept: '.csv,text/csv', id: 'in-csv' });
  const upload = () => {
    if (!imgIn.files.length || !csvIn.files.length) { alert('Choose image files and a metadata CSV.'); return; }
    const fd = new FormData();
    for (const f of imgIn.files) fd.append('images', f);
    fd.append('metadata', csvIn.files[0]);
    resetUi();
    run('Uploading and profiling…', () => api('/api/dataset', { method: 'POST', body: fd }));
  };
  const kids = [h('h2', {}, '1 · Data')];
  kids.push(h('div', { class: 'row' },
    h('button', { onclick: () => { resetUi(); run('Generating sample dataset…', () => post('/api/dataset/sample')); } }, 'Load sample dataset'),
    h('span', { class: 'muted' }, 'or upload'),
    h('label', {}, 'images ', imgIn), h('label', {}, 'metadata CSV (needs a filename column) ', csvIn),
    h('button', { onclick: upload }, 'Upload')));
  const p = S.profile;
  if (p) {
    kids.push(h('p', {}, `${p.images} images, ${p.rows} metadata rows, ${p.matched} matched`,
      p.unmatched_rows ? h('span', { class: 'warn' }, ` — ${p.unmatched_rows} rows without an image were dropped`) : ''));
    kids.push(h('div', { class: 'thumbs strip' }, S.images.slice(0, 24).map(f => h('img', { src: imageUrl(f), title: f, class: 'thumb sm' })),
      S.images.length > 24 ? h('span', { class: 'muted' }, `+${S.images.length - 24} more`) : ''));
    // r3 as a table, r4 as charts
    kids.push(h('div', { class: 'profile' },
      p.columns.filter(c => c.column !== 'filename').map(c =>
        h('div', { class: 'card' },
          h('div', { class: 'card-title' }, c.column, h('span', { class: 'muted' }, ` ${c.type} · ${c.unique} unique · ${c.missing} missing`)),
          barChart(c.bins.map(b => ({ label: b.value, value: b.count })), { width: 250 })))));
  }
  sec.replaceChildren(...kids);
}

// ---------------------------------------------------------------- Process 1: [human select] r5, [human specify] r6, [tool decompose] r7–9, [tool train] r10_1
function renderSetup() {
  const sec = $('sec-setup');
  if (!S.profile) { sec.replaceChildren(); return; }
  const kids = [h('h2', {}, '2 · Setup & train')];
  const candidates = S.profile.columns.filter(c => c.column !== 'filename' && c.unique >= 2 && c.unique <= 20);
  if (S.splits && !ui.editSetup) {
    kids.push(h('p', {}, 'Label column: ', h('b', {}, S.target), ' · task: ', h('i', {}, S.config.task), ' ',
      h('button', { class: 'link', onclick: () => { ui.editSetup = true; render(); } }, 'change setup (restarts training)')));
  } else {
    const cfg = S.config || { task: '', train_frac: 0.6, val_frac: 0.2, seed: 42, grid: 6, annotation_weight: 0.6 };
    const target = h('select', { id: 'f-target' }, candidates.map(c => h('option', { value: c.column, selected: c.column === (S.target || 'shape') }, `${c.column} (${c.unique} classes)`)));
    const task = h('textarea', { id: 'f-task', rows: 2 });
    const defaultTask = () => `Classify the image by its ${target.value}.`;
    task.value = cfg.task || defaultTask();
    target.addEventListener('change', () => { if (!S.config) task.value = defaultTask(); });
    const num = (id, v, step, min, max) => h('input', { id, type: 'number', value: v, step, min, max });
    const form = h('div', { class: 'form' },
      h('label', {}, 'Label column (r5)', target),
      h('label', { class: 'wide' }, 'Task description for the model (r6)', task),
      h('label', {}, 'Train fraction', num('f-train', cfg.train_frac, 0.05, 0.1, 0.9)),
      h('label', {}, 'Validation fraction', num('f-val', cfg.val_frac, 0.05, 0.05, 0.8)),
      h('label', {}, 'Random seed', num('f-seed', cfg.seed, 1)),
      h('label', {}, 'Evidence grid size', num('f-grid', cfg.grid, 1, 3, 12)),
      h('label', {}, 'Annotation weight', num('f-weight', cfg.annotation_weight, 0.1, 0, 1)));
    const go = () => {
      const body = { target: target.value, config: {
        task: task.value.trim(), train_frac: +$('f-train').value, val_frac: +$('f-val').value,
        seed: +$('f-seed').value, grid: +$('f-grid').value, annotation_weight: +$('f-weight').value } };
      ui.editSetup = false; resetUi();
      run('Splitting and training…', () => post('/api/setup', body));
    };
    kids.push(form, h('div', { class: 'row' }, h('button', { class: 'primary', onclick: go }, 'Split & train'),
      S.splits ? h('button', { onclick: () => { ui.editSetup = false; render(); } }, 'Cancel') : ''));
  }
  if (S.splits) {
    kids.push(h('div', { class: 'splits' }, ['train', 'val', 'test'].map(k =>
      h('div', { class: 'card' }, h('div', { class: 'card-title' }, { train: 'Train (r7)', val: 'Validation (r8)', test: 'Test (r9), held out' }[k], h('span', { class: 'muted' }, ` ${S.splits[k].length} images`)),
        h('div', { class: 'thumbs strip' }, S.splits[k].slice(0, 12).map(f => h('img', { src: imageUrl(f), class: 'thumb xs', title: `${f}: ${S.truth[f]}` })))))));
    kids.push(modelCard(S.models[S.active_model - 1], 'Active model'));
  }
  sec.replaceChildren(...kids);
}

// r10 rendered as values: priors + attention heatmaps per class
function modelCard(m, title) {
  return h('div', { class: 'card model' },
    h('div', { class: 'card-title' }, `${title}: r10 v${m.version}`, h('span', { class: 'muted' }, ` · ${m.source} · ${m.guided_examples} guided examples`)),
    h('div', { class: 'row' }, m.classes.map(c => h('div', { class: 'heat-wrap' }, gridHeat(m.grids[c]),
      h('div', {}, c), h('div', { class: 'muted' }, `prior ${m.priors[c].toFixed(2)}`)))));
}

// ---------------------------------------------------------------- Process 2 (and 3)
function renderRound() {
  const sec = $('sec-round');
  const r = round();
  if (!r || !S.splits) { sec.replaceChildren(); return; }
  const tagA = `r${r.round}a`, tagB = `r${r.round}b`;
  const kids = [h('h2', {}, `3 · Round ${r.round} — diagnose with model v${r.model_before}`)];
  kids.push(h('div', { class: 'row' },
    h('button', { class: 'primary', onclick: () => { resetUi(); run(`The model is labelling ${S.splits.val.length} validation images…`, () => post('/api/round/assign')); } },
      r.predictions ? 'Re-run model on validation set' : 'Run model on validation set'),
    h('span', { class: 'muted' }, 'model assign → labels (r11) → saliency overlays (r12)')));
  if (!r.predictions) { sec.replaceChildren(...kids); return; }

  // r11 summarised as a confusion matrix; clicking a cell = [human select] r13 + r14
  const cm = r.baseline.confusion;
  const matrix = h('table', { class: 'cm' },
    h('tr', {}, h('th', { class: 'corner' }, 'true ↓ / predicted →'), cm.predicted.map(p => h('th', {}, p))),
    cm.classes.map(t => h('tr', {}, h('th', {}, t), cm.predicted.map(p => {
      const n = cm.matrix[t][p];
      const sel = r.cell && r.cell.true_class === t && r.cell.pred_class === p;
      return h('td', { class: `${t === p ? 'diag' : n ? 'err' : ''} ${sel ? 'sel' : ''}`,
        onclick: () => { ui.picked.clear(); run('Ranking…', () => post('/api/round/rank', { true_class: t, pred_class: p })); } }, n);
    }))));
  const acc = r.baseline.overall.find(o => o.metric === 'accuracy').value;
  kids.push(h('div', { class: 'cols' },
    h('div', { class: 'card' }, h('div', { class: 'card-title' }, 'Confusion matrix (validation)', h('span', { class: 'muted' }, ` accuracy ${fmt3(acc)}`)),
      matrix, h('p', { class: 'muted' }, 'Click a cell to rank its images.')),
    gallery(r, tagA)));

  // r15 ranked table with r16 selection
  if (r.ranked) {
    const { true_class: t, pred_class: p } = r.cell;
    const cols = S.columns.filter(c => c !== 'filename' && c !== S.target).slice(0, 4);
    kids.push(h('div', { class: 'card' },
      h('div', { class: 'card-title' }, `Ranked images: true ${t}, predicted ${p}`, h('span', { class: 'muted' }, t === p ? ' · least confident first' : ' · most confident mistakes first')),
      r.ranked.length === 0 ? h('p', { class: 'muted' }, 'No images in this cell.') :
        h('table', { class: 'tbl' },
          h('tr', {}, h('th', {}, 'pick'), h('th', {}, '#'), h('th', {}, 'saliency'), h('th', {}, 'file'), h('th', {}, 'confidence'), cols.map(c => h('th', {}, c))),
          r.ranked.map(row => h('tr', { class: ui.picked.has(row.filename) ? 'picked' : '' },
            h('td', {}, h('input', { type: 'checkbox', checked: ui.picked.has(row.filename), onchange: e => {
              e.target.checked ? ui.picked.add(row.filename) : ui.picked.delete(row.filename); render(); } })),
            h('td', {}, row.rank), h('td', {}, h('img', { src: overlayUrl(tagA, row.filename), class: 'thumb sm' })),
            h('td', {}, row.filename), h('td', {}, fmt3(row.confidence)), cols.map(c => h('td', {}, row[c] ?? '')))))));
  }

  // r17: draw regions on picked images
  const toAnnotate = [...new Set([...ui.picked, ...Object.keys(ui.boxes)])];
  if (toAnnotate.length) {
    const nBoxes = toAnnotate.reduce((n, f) => n + (ui.boxes[f]?.length || 0), 0);
    kids.push(h('div', { class: 'card' },
      h('div', { class: 'card-title' }, '4 · Annotate: drag rectangles over the region that should decide the label'),
      h('div', { class: 'annot-grid' }, toAnnotate.map(f => annotator(f))),
      h('div', { class: 'row' },
        h('button', { class: 'primary', disabled: !nBoxes, onclick: refine }, `Retrain with ${nBoxes} region(s) & re-evaluate`),
        h('span', { class: 'muted' }, 'tool train → r10_2 → model assign → r18 → tool evaluate → r19'))));
  }

  if (r.metrics) kids.push(evaluationPanel(r, tagA, tagB));
  sec.replaceChildren(...kids);
}

// r12 gallery; in approve mode it is Process 3's [human select] r22
function gallery(r, tagA) {
  const preds = r.predictions;
  const head = h('div', { class: 'card-title' }, 'Saliency maps (r12)',
    h('button', { class: 'link', onclick: () => { ui.approveMode = !ui.approveMode; ui.approved.clear(); render(); } },
      ui.approveMode ? 'cancel approving' : 'approve correct explanations…'));
  const items = preds.map(p => {
    const t = S.truth[p.filename], ok = p.label === t, on = ui.approved.has(p.filename);
    return h('figure', { class: `tile ${ok ? 'ok' : 'bad'} ${on ? 'approved' : ''} ${ui.approveMode ? 'clickable' : ''}`,
      onclick: ui.approveMode ? () => { on ? ui.approved.delete(p.filename) : ui.approved.add(p.filename); render(); } : null },
      h('img', { src: overlayUrl(tagA, p.filename), class: 'thumb md', title: p.filename }),
      h('figcaption', {}, p.invalid ? h('span', { class: 'warn' }, 'no valid output') : `${p.label} (${fmt3(p.confidence)})`, h('br'), h('span', { class: 'muted' }, `true: ${t}`)));
  });
  const foot = ui.approveMode ? h('div', { class: 'row' },
    h('button', { class: 'primary', disabled: !ui.approved.size, onclick: () => {
      const approved = [...ui.approved]; resetUi();
      run('Training on approved explanations…', () => post('/api/round/approve', { approved }));
    } }, `Train with ${ui.approved.size} approved explanation(s)`),
    h('span', { class: 'muted' }, 'r22 → tool translate → masks r23 → tool train → r10_2; starts a new round')) : '';
  return h('div', { class: 'card grow' }, head, h('div', { class: 'gallery' }, items), foot);
}

function annotator(file) {
  const size = 192;
  const canvas = h('canvas', { width: size, height: size, class: 'annot' });
  const img = new Image();
  img.src = imageUrl(file);
  const boxes = (ui.boxes[file] ||= []);
  const draw = (tmp) => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    if (img.complete) ctx.drawImage(img, 0, 0, size, size);
    ctx.lineWidth = 2;
    for (const b of [...boxes, ...(tmp ? [tmp] : [])]) {
      ctx.strokeStyle = '#16a34a'; ctx.fillStyle = 'rgba(22,163,74,0.25)';
      ctx.fillRect(b.x * size, b.y * size, b.w * size, b.h * size);
      ctx.strokeRect(b.x * size, b.y * size, b.w * size, b.h * size);
    }
  };
  img.onload = () => draw();
  let start = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  const rect = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
  canvas.addEventListener('pointerdown', e => { start = pos(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (start) draw(rect(start, pos(e))); });
  canvas.addEventListener('pointerup', e => {
    if (!start) return;
    const b = rect(start, pos(e)); start = null;
    if (b.w > 0.02 && b.h > 0.02) boxes.push(b);
    draw(); renderSteps(); refreshRefineButton();
  });
  return h('div', { class: 'annot-item' }, canvas,
    h('div', { class: 'row' }, h('span', { class: 'muted' }, `${file} · true ${S.truth[file]}`),
      h('button', { class: 'link', onclick: () => { boxes.length = 0; draw(); refreshRefineButton(); } }, 'clear'),
      h('button', { class: 'link', onclick: () => { ui.picked.delete(file); delete ui.boxes[file]; render(); } }, 'remove')));
}

function refreshRefineButton() {
  const n = Object.values(ui.boxes).reduce((a, b) => a + b.length, 0);
  const btn = [...document.querySelectorAll('button.primary')].find(b => b.textContent.startsWith('Retrain'));
  if (btn) { btn.disabled = !n; btn.textContent = `Retrain with ${n} region(s) & re-evaluate`; }
}

function refine() {
  const annotations = Object.fromEntries(Object.entries(ui.boxes).filter(([, b]) => b.length));
  run('Retraining, re-labelling and evaluating…', async () => {
    await post('/api/round/annotations', { annotations });
    return post('/api/round/refine');
  });
}

// r19 + r20 + r21 + human_1 evaluate
function evaluationPanel(r, tagA, tagB) {
  const changed = r.new_predictions.filter((p, i) => p.label !== r.predictions[i]?.label);
  const compare = r.new_predictions.map((p, i) => {
    const before = r.predictions.find(q => q.filename === p.filename), t = S.truth[p.filename];
    return h('div', { class: 'pair' + (changed.includes(p) ? ' changed' : '') },
      h('figure', { class: `tile ${before?.label === t ? 'ok' : 'bad'}` }, h('img', { src: overlayUrl(tagA, p.filename), class: 'thumb sm' }), h('figcaption', {}, `${before?.label}`)),
      h('span', { class: 'arrow' }, '→'),
      h('figure', { class: `tile ${p.label === t ? 'ok' : 'bad'}` }, h('img', { src: overlayUrl(tagB, p.filename), class: 'thumb sm' }), h('figcaption', {}, `${p.label}`)),
      h('div', { class: 'muted' }, `true ${t}`));
  });
  const reviewUrl = `${location.origin}/review.html`;
  return h('div', { class: 'card eval' },
    h('h2', {}, `5 · Evaluate round ${r.round}: model v${r.model_before} → v${r.model_after}`),
    h('div', { class: 'cols' },
      h('div', {}, h('div', { class: 'card-title' }, 'Metrics (r19)'), metricComparison(r.baseline, r.metrics)),
      modelCard(S.models[r.model_after - 1], 'Refined model')),
    h('div', { class: 'card-title' }, `Saliency before → after (r20) · ${changed.length} prediction(s) changed`),
    h('div', { class: 'pairs' }, compare),
    h('div', { class: 'card-title' }, 'Reviewer feedback (r21)'),
    r.reviews.length ? h('ul', { class: 'reviews' }, r.reviews.map(v => h('li', {}, h('b', {}, v.reviewer + ': '), v.text)))
      : h('p', { class: 'muted' }, 'Waiting for a reviewer. Share this page with them: ', h('a', { href: reviewUrl, target: '_blank' }, reviewUrl), ' ',
          h('button', { class: 'link', onclick: load }, 'refresh')),
    h('div', { class: 'row' },
      h('button', { class: 'primary', disabled: !r.reviews.length, onclick: () => { resetUi(); run('Starting next round…', () => post('/api/round/decision', { decision: 'accept' })); } }, `Accept v${r.model_after} & start next round`),
      h('button', { disabled: !r.reviews.length, onclick: () => { resetUi(); run('Starting next round…', () => post('/api/round/decision', { decision: 'revert' })); } }, `Revert to v${r.model_before} & start next round`)));
}

function renderHistory() {
  const done = S.rounds.filter(r => r.decision);
  if (!done.length) { $('sec-history').replaceChildren(); return; }
  const acc = m => fmt3(m?.overall.find(o => o.metric === 'accuracy')?.value);
  const al = m => fmt3(m?.overall.find(o => o.metric === 'evidence_alignment')?.value);
  $('sec-history').replaceChildren(h('h2', {}, 'Earlier rounds'), h('table', { class: 'tbl' },
    h('tr', {}, ['round', 'model', 'acc before', 'acc after', 'alignment after', 'guidance', 'decision', 'reviews'].map(c => h('th', {}, c))),
    done.map(r => h('tr', {}, h('td', {}, r.round), h('td', {}, `v${r.model_before} → v${r.model_after}`),
      h('td', {}, acc(r.baseline)), h('td', {}, acc(r.metrics)), h('td', {}, al(r.metrics)),
      h('td', {}, r.approved.length ? `${r.approved.length} approved maps` : `${Object.keys(r.annotations).length} annotated images`),
      h('td', {}, r.decision), h('td', {}, r.reviews.map(v => `${v.reviewer}: ${v.text}`).join(' | '))))));
}

function resetUi() { ui.picked.clear(); ui.boxes = {}; ui.approved.clear(); ui.approveMode = false; }

load();
setInterval(async () => {  // pick up reviewer feedback without a manual refresh
  const r = S && round();
  if (r?.metrics && !r.reviews.length && $('busy').hidden) {
    const s = await api('/api/state');
    const nr = s.rounds[s.rounds.length - 1];
    if (nr?.reviews.length) { S = s; render(); }
  }
}, 4000);
