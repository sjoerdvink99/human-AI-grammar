// System X frontend. Views map to the design's processes:
//   Setup & features  → process 1 (human specify, model extract)
//   Label & learn     → processes 2 and 3 (human select/assign, tool generate/assign/evaluate/select)
//   Rule editor       → process 4 (tool evaluate importance, human modify, tool assign/evaluate)

let S = null; // server state
const ui = {
  tab: location.hash.slice(1) || 'setup',
  selection: new Set(), // seed_images (before rules) / images_to_label (after rules)
  lastClicked: null,
  filter: 'all',
  draft: null, // rules being edited in the rule editor (becomes rules_3 on preview)
  draftBanned: null,
  dirty: false,
  focus: null, // focused clause index in draft
  textMode: false,
  text: '',
  busy: null,
};
const VARS = ['X', 'Y', 'Z', 'W', 'V', '_'];

// ---------- helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
async function act(label, fn) {
  ui.busy = label;
  render();
  try {
    const res = await fn();
    if (res && res.images) S = res;
  } catch (e) {
    toast(e.message, true);
  } finally {
    ui.busy = null;
    render();
  }
}
function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), err ? 6000 : 2500);
}
const classes = () => S.predicateConfig.classes;
const color = (c) => `var(--c${Math.max(0, classes().indexOf(c)) % 8})`;
const pct = (x) => `${Math.round((x ?? 0) * 100)}%`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtLit = (l) => `${l.neg ? 'not ' : ''}${l.pred}${l.args.length ? `(${l.args.join(', ')})` : ''}`;
const fmtClause = (c) => `${c.head} :- ${c.body.length ? c.body.map(fmtLit).join(', ') : 'true'}.`;

function highlight(text, locked) {
  const m = text.match(/^(\w+)\s*:-\s*(.*)$/);
  if (!m) return esc(text);
  const body = esc(m[2])
    .replace(/\bnot\b/g, '<span class="tok-not">not</span>')
    .replace(/\b([a-z][a-z0-9_]*)(?=\(|,|\.|$)/g, (s) => (s === 'not' ? s : `<span class="tok-pred">${s}</span>`))
    .replace(/\b([A-Z][A-Za-z0-9]*|_)\b/g, '<span class="tok-var">$1</span>');
  return `${locked ? '<span class="tok-lock">@locked </span>' : ''}<span class="tok-head">${esc(m[1])}</span> <span class="tok-op">:-</span> ${body}`;
}

function predicates() {
  const pc = S.predicateConfig;
  return [
    ...pc.objectTypes.map((t) => ({ name: t.name, arity: 1, kind: 'object' })),
    ...pc.attributes.map((t) => ({ name: t.name, arity: 1, kind: 'attribute' })),
    ...pc.relations.map((t) => ({ name: t.name, arity: 2, kind: 'relation' })),
    ...pc.sceneAttributes.map((t) => ({ name: t.name, arity: 0, kind: 'scene' })),
  ];
}
const arityOf = (p) => predicates().find((x) => x.name === p)?.arity ?? 1;

function showFeatures(id) {
  const im = [...S.images, ...S.holdoutImages].find((i) => i.id === id);
  const f = S.visualFeatures[id] ?? S.holdoutFeatures[id];
  const d = document.getElementById('detail');
  const auto = S.autoLabels[id] ?? S.ruleAccuracy?.predictions?.[id];
  const rulesFired = S.rules.filter((r) => auto?.firing?.includes(r.head));
  d.replaceChildren(
    h('img', { src: im.url }),
    h('h2', {}, im.filename),
    S.holdoutLabels[id] ? h('div', {}, 'Holdout label: ', h('b', {}, S.holdoutLabels[id])) : null,
    S.manualLabels[id] ? h('div', {}, 'Manual label: ', h('b', {}, S.manualLabels[id])) : null,
    auto ? h('div', {}, 'Rule label: ', h('b', {}, auto.label ?? '— (no rule fires)'), auto.firing?.length > 1 ? ` · conflict: ${auto.firing.join(', ')}` : '') : null,
    h('h3', {}, 'Visual predicates'),
    f
      ? h(
          'div',
          { class: 'formal' },
          [
            ...f.objects.map((o) => `${o.type}(${o.id})${o.attributes.length ? '  ' + o.attributes.map((a) => `${a}(${o.id})`).join(' ') : ''}`),
            ...f.relations.map((r) => `${r.predicate}(${r.subject}, ${r.object})`),
            ...f.scene,
          ].join('\n') || '(nothing detected)',
        )
      : h('div', { class: 'muted' }, S.featureErrors[id] ? `Extraction failed: ${S.featureErrors[id]}` : 'Not extracted yet'),
    rulesFired.length ? h('h3', {}, 'Rules of firing classes') : null,
    rulesFired.map((r) => h('code', { class: 'rule', html: highlight(fmtClause(r), r.locked) })),
    h('div', { style: { clear: 'both', textAlign: 'right' } }, h('button', { class: 'btn', onclick: () => d.close() }, 'Close')),
  );
  d.showModal();
}

// ---------- process 1: Setup & features ----------
function termsToText(xs) {
  return xs.map((t) => (t.description ? `${t.name}: ${t.description}` : t.name)).join('\n');
}
function textToTerms(s) {
  return s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.indexOf(':');
    return i < 0 ? { name: l } : { name: l.slice(0, i).trim(), description: l.slice(i + 1).trim() };
  });
}
async function readFiles(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith('image/'));
  return Promise.all(
    files.map(
      (f) =>
        new Promise((res) => {
          const r = new FileReader();
          r.onload = () => res({ name: f.name, data: String(r.result).split(',')[1] });
          r.readAsDataURL(f);
        }),
    ),
  );
}
async function upload(set, fileList) {
  const files = await readFiles(fileList);
  for (let i = 0; i < files.length; i += 20) S = await api('POST', '/api/images', { set, files: files.slice(i, i + 20) });
  toast(`Uploaded ${files.length} image(s)`);
}

function renderSetup() {
  const pc = S.predicateConfig, ec = S.extractorConfig;
  const job = S.job;
  const form = {};
  const collect = () => ({
    predicateConfig: {
      classes: form.classes.value.split(',').map((s) => s.trim()).filter(Boolean),
      objectTypes: textToTerms(form.objectTypes.value),
      attributes: textToTerms(form.attributes.value),
      relations: textToTerms(form.relations.value),
      sceneAttributes: textToTerms(form.sceneAttributes.value),
    },
    extractorConfig: {
      model: form.model.value,
      batchSize: +form.batchSize.value,
      concurrency: +form.concurrency.value,
      extractAttributes: form.extractAttributes.checked,
      extractRelations: form.extractRelations.checked,
      extractScene: form.extractScene.checked,
      notes: form.notes.value,
    },
  });
  const thumbs = (list, featMap, withLabels) =>
    h(
      'div',
      { class: 'thumbs' },
      list.map((im) =>
        h(
          'div',
          { class: 't' },
          h('img', { src: im.url, title: im.filename, onclick: () => showFeatures(im.id) }),
          featMap[im.id] ? h('span', { class: 'dot', title: 'features extracted' }) : S.featureErrors[im.id] ? h('span', { class: 'dot err', title: S.featureErrors[im.id] }) : null,
          withLabels
            ? h(
                'select',
                {
                  style: { width: '64px', fontSize: '11px' },
                  onchange: (e) => act('Saving label', () => api('POST', '/api/holdout-labels', { labels: { [im.id]: e.target.value } })),
                },
                h('option', { value: '' }, '—'),
                classes().map((c) => h('option', { value: c, selected: S.holdoutLabels[im.id] === c }, c)),
              )
            : null,
        ),
      ),
    );
  const nFeat = Object.keys(S.visualFeatures).length + Object.keys(S.holdoutFeatures).length;
  const nImgs = S.images.length + S.holdoutImages.length;
  const unlabeledHoldout = S.holdoutImages.filter((i) => !S.holdoutLabels[i.id]).length;

  return h(
    'div',
    {},
    h(
      'div',
      { class: 'panel row' },
      h('b', {}, 'Project'),
      h('span', { class: 'muted' }, `${S.images.length} images · ${S.holdoutImages.length} holdout · ${classes().length} classes · features for ${nFeat}/${nImgs}`),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn', onclick: () => act('Loading demo', () => api('POST', '/api/demo')) }, 'Load demo dataset (shapes)'),
      h('button', { class: 'btn', onclick: () => confirm('Delete all images, labels and rules?') && act('Resetting', () => api('POST', '/api/reset')) }, 'Reset project'),
    ),
    h(
      'div',
      { class: 'grid2' },
      h(
        'div',
        { class: 'panel' },
        h('h2', {}, 'Image collection to label'),
        h('div', { class: 'row' }, h('input', { type: 'file', multiple: true, accept: 'image/*', onchange: (e) => act('Uploading', () => upload('pool', e.target.files)) }), S.images.length ? h('button', { class: 'btn small', onclick: () => act('Clearing', () => api('DELETE', '/api/images/pool')) }, 'Clear') : null),
        S.images.length ? thumbs(S.images, S.visualFeatures, false) : h('p', { class: 'muted' }, 'No images yet.'),
      ),
      h(
        'div',
        { class: 'panel' },
        h('h2', {}, 'Labeled holdout set'),
        h(
          'div',
          { class: 'row' },
          h('input', { type: 'file', multiple: true, accept: 'image/*', onchange: (e) => act('Uploading', () => upload('holdout', e.target.files)) }),
          h('label', { class: 'small muted' }, 'labels CSV (filename,label): ', h('input', { type: 'file', accept: '.csv,text/csv', onchange: async (e) => { const csv = await e.target.files[0].text(); act('Saving labels', () => api('POST', '/api/holdout-labels', { csv })); } })),
          S.holdoutImages.length ? h('button', { class: 'btn small', onclick: () => act('Clearing', () => api('DELETE', '/api/images/holdout')) }, 'Clear') : null,
        ),
        unlabeledHoldout ? h('p', { class: 'small', style: { color: 'var(--warn)' } }, `${unlabeledHoldout} holdout image(s) have no label; they are ignored for accuracy.`) : null,
        S.holdoutImages.length ? thumbs(S.holdoutImages, S.holdoutFeatures, true) : h('p', { class: 'muted' }, 'No holdout images yet.'),
      ),
    ),
    h(
      'div',
      { class: 'grid2' },
      h(
        'div',
        { class: 'panel' },
        h('h2', {}, 'Task-specific visual predicates'),
        h('p', { class: 'small muted' }, 'One predicate per line, optionally "name: what it means". Rules can only use these predicates.'),
        h('label', { class: 'field' }, h('span', {}, 'Classes (comma separated; holdout labels are added automatically)'), (form.classes = h('input', { type: 'text', style: { width: '100%' }, value: pc.classes.join(', ') }))),
        h(
          'div',
          { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, 'Object types — unary, e.g. dog(X)'), (form.objectTypes = h('textarea', {}, termsToText(pc.objectTypes)))),
          h('label', { class: 'field' }, h('span', {}, 'Object attributes — unary, e.g. red(X)'), (form.attributes = h('textarea', {}, termsToText(pc.attributes)))),
          h('label', { class: 'field' }, h('span', {}, 'Spatial relations — binary, e.g. above(X, Y)'), (form.relations = h('textarea', {}, termsToText(pc.relations)))),
          h('label', { class: 'field' }, h('span', {}, 'Scene attributes — 0-ary, e.g. outdoor'), (form.sceneAttributes = h('textarea', {}, termsToText(pc.sceneAttributes)))),
        ),
      ),
      h(
        'div',
        { class: 'panel' },
        h('h2', {}, 'Pre-trained vision model'),
        h(
          'label',
          { class: 'field' },
          h('span', {}, 'Model'),
          (form.model = h('select', {}, ['haiku', 'sonnet', 'opus'].map((m) => h('option', { value: m, selected: ec.model === m }, `Claude ${m} (vision)`)))),
        ),
        h(
          'div',
          { class: 'row' },
          h('label', { class: 'field' }, h('span', {}, 'Images per call'), (form.batchSize = h('input', { type: 'number', min: 1, max: 10, value: ec.batchSize, style: { width: '80px' } }))),
          h('label', { class: 'field' }, h('span', {}, 'Parallel calls'), (form.concurrency = h('input', { type: 'number', min: 1, max: 8, value: ec.concurrency, style: { width: '80px' } }))),
        ),
        h('div', { class: 'row' },
          h('label', {}, (form.extractAttributes = h('input', { type: 'checkbox', checked: ec.extractAttributes })), ' attributes'),
          h('label', {}, (form.extractRelations = h('input', { type: 'checkbox', checked: ec.extractRelations })), ' spatial relations'),
          h('label', {}, (form.extractScene = h('input', { type: 'checkbox', checked: ec.extractScene })), ' scene attributes'),
        ),
        h('label', { class: 'field' }, h('span', {}, 'Extra instructions for the extractor'), (form.notes = h('textarea', { style: { minHeight: '50px' } }, ec.notes))),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', onclick: () => act('Saving', () => api('PUT', '/api/config', collect())) }, 'Save settings'),
          h('button', {
            class: 'btn primary',
            disabled: job?.status === 'running',
            onclick: () => act('Starting extraction', async () => { await api('PUT', '/api/config', collect()); const s = await api('POST', '/api/extract', {}); poll(); return s; }),
          }, 'Extract predicates (missing)'),
          h('button', {
            class: 'btn',
            disabled: job?.status === 'running',
            onclick: () => confirm('Re-extract predicates for every image?') && act('Starting extraction', async () => { await api('PUT', '/api/config', collect()); const s = await api('POST', '/api/extract', { all: true }); poll(); return s; }),
          }, 'Re-extract all'),
        ),
        job
          ? h('div', {},
              h('div', { class: 'progress' }, h('div', { style: { width: pct(job.total ? job.done / job.total : 1) } })),
              h('div', { class: 'small muted' }, job.status === 'running' ? h('span', { class: 'spinner' }) : null, ` ${job.status}: ${job.done}/${job.total} images`, job.error ? ` — ${job.error}` : ''),
            )
          : null,
        Object.keys(S.featureErrors).length ? h('p', { class: 'small', style: { color: 'var(--bad)' } }, `${Object.keys(S.featureErrors).length} image(s) failed; run "Extract predicates (missing)" again.`) : null,
        nFeat && job?.status !== 'running' ? h('p', {}, h('button', { class: 'btn', onclick: () => setTab('label') }, 'Continue to labeling →')) : null,
      ),
    ),
  );
}

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  while (true) {
    await new Promise((r) => setTimeout(r, 1200));
    S = await api('GET', '/api/state');
    render();
    if (S.job?.status !== 'running') break;
  }
  polling = false;
  if (S.job?.status === 'done') toast('Feature extraction finished');
}

// ---------- processes 2 & 3: Label & learn ----------
function filteredImages() {
  const rec = new Map(S.recommendedImages.map((r) => [r.imageId, r]));
  const f = ui.filter;
  return S.images.filter((im) => {
    const a = S.autoLabels[im.id], m = S.manualLabels[im.id];
    if (f === 'recommended') return rec.has(im.id);
    if (f === 'conflict') return a?.firing?.length > 1;
    if (f === 'norule') return a && !a.label;
    if (f === 'manual') return !!m;
    if (f === 'unlabeled') return !m;
    if (f === 'disagree') return m && a && a.label !== m;
    if (f.startsWith('auto:')) return a?.label === f.slice(5);
    return true;
  });
}

function assign(label) {
  if (!ui.selection.size) return toast('Select images first (click; shift-click for a range)', true);
  const ids = [...ui.selection];
  act('Saving labels', async () => {
    const s = await api('POST', '/api/labels', { imageIds: ids, label });
    ui.selection.clear();
    return s;
  });
}

function accuracyPanel(acc, prev) {
  if (!acc) return h('p', { class: 'muted small' }, 'No rules evaluated yet.');
  const d = (now, before) => {
    if (before == null) return '';
    const x = Math.round((now - before) * 100);
    return x ? h('span', { class: `delta ${x > 0 ? 'up' : 'down'}` }, ` ${x > 0 ? '+' : ''}${x}`) : '';
  };
  return h(
    'div',
    {},
    h('div', { class: 'bar' }, h('b', {}, 'overall'), h('div', { class: 'track' }, h('div', { style: { width: pct(acc.overall.accuracy), background: 'var(--ink)' } })), h('span', {}, pct(acc.overall.accuracy), d(acc.overall.accuracy, prev?.overall.accuracy))),
    Object.entries(acc.perClass).map(([c, s]) =>
      h('div', { class: 'bar', title: `recall ${pct(s.recall)} (${s.correct}/${s.support}) · precision ${pct(s.precision)}` },
        h('span', { style: { color: color(c), fontWeight: 600 } }, c),
        h('div', { class: 'track' }, h('div', { style: { width: pct(s.recall), background: color(c) } })),
        h('span', {}, pct(s.recall), d(s.recall, prev?.perClass[c]?.recall)),
      ),
    ),
    h('div', { class: 'small muted' }, `holdout n=${acc.overall.n} · coverage ${pct(acc.overall.coverage)} · bars = per-class accuracy (recall); hover for precision`),
  );
}

function historyPanel() {
  if (!S.history.length) return null;
  return h('div', { class: 'panel' },
    h('h3', {}, 'Rounds'),
    h('table', { class: 'hist' },
      h('tr', {}, h('th', {}, 'v'), h('th', {}, 'step'), h('th', {}, 'labels'), h('th', {}, 'rules'), h('th', {}, 'acc'), h('th', {})),
      [...S.history].reverse().map((r, i) =>
        h('tr', {},
          h('td', {}, r.version), h('td', {}, r.kind), h('td', {}, r.manualLabelCount), h('td', {}, r.rules.length), h('td', {}, pct(r.accuracy.overall.accuracy)),
          h('td', {}, i === 0 ? h('span', { class: 'small muted' }, 'current') : h('button', { class: 'btn small', onclick: () => act('Reverting', () => api('POST', '/api/revert', { version: r.version })) }, 'revert')),
        ),
      ),
    ),
  );
}

function rulesSummary() {
  if (!S.rules.length) return h('p', { class: 'muted small' }, 'No rules yet. Label a few examples of each class and press "Learn rules".');
  return classes().map((c) =>
    h('div', {},
      h('h3', { style: { color: color(c) } }, c),
      S.rules.filter((r) => r.head === c).length
        ? S.rules.filter((r) => r.head === c).map((r) => h('code', { class: 'rule', title: `covers ${r.stats?.p ?? 0} labeled ${c}, ${r.stats?.n ?? 0} other`, html: highlight(fmtClause(r), r.locked) + ` <span class="tok-op">% +${r.stats?.p ?? 0} −${r.stats?.n ?? 0}</span>` }))
        : h('div', { class: 'small muted' }, 'no rule (label more examples)'),
    ),
  );
}

function renderLabel() {
  const hasRules = S.history.length > 0;
  const nFeat = Object.keys(S.visualFeatures).length;
  if (!S.images.length) return h('div', { class: 'panel empty' }, 'Upload images in Setup first.');
  const imgs = filteredImages();
  const rec = new Map(S.recommendedImages.map((r) => [r.imageId, r]));
  const prev = S.history.length > 1 ? S.history[S.history.length - 2].accuracy : null;
  const counts = {
    recommended: S.recommendedImages.length,
    conflict: S.images.filter((i) => S.autoLabels[i.id]?.firing?.length > 1).length,
    norule: S.images.filter((i) => S.autoLabels[i.id] && !S.autoLabels[i.id].label).length,
    manual: Object.keys(S.manualLabels).length,
    disagree: S.images.filter((i) => S.manualLabels[i.id] && S.autoLabels[i.id] && S.autoLabels[i.id].label !== S.manualLabels[i.id]).length,
  };
  const filters = [
    ['all', `All ${S.images.length}`],
    ...(hasRules ? [['recommended', `★ Suggested ${counts.recommended}`], ['conflict', `Conflicts ${counts.conflict}`], ['norule', `No rule ${counts.norule}`], ['disagree', `Rule ≠ manual ${counts.disagree}`]] : []),
    ['manual', `Labeled ${counts.manual}`],
    ['unlabeled', 'Unlabeled'],
    ...(hasRules ? classes().map((c) => [`auto:${c}`, `rule: ${c}`]) : []),
  ];

  const onCard = (e, id) => {
    if (e.shiftKey && ui.lastClicked) {
      const ids = imgs.map((i) => i.id);
      const [a, b] = [ids.indexOf(ui.lastClicked), ids.indexOf(id)].sort((x, y) => x - y);
      ids.slice(a, b + 1).forEach((x) => ui.selection.add(x));
    } else if (ui.selection.has(id)) ui.selection.delete(id);
    else ui.selection.add(id);
    ui.lastClicked = id;
    render();
  };

  return h(
    'div',
    { class: 'layout3' },
    h('div', { class: 'sticky' },
      h('div', { class: 'panel' },
        h('h2', {}, hasRules ? 'Refine by labeling' : 'Bootstrap: label seed examples'),
        h('p', { class: 'small muted' }, hasRules
          ? 'Review suggested or wrongly labeled images, select them, and assign the correct class. Then update the rules.'
          : 'Select a few example images of each class (click, shift-click), then assign their class.'),
        h('div', { class: 'small' }, h('b', {}, ui.selection.size), ` selected ${hasRules ? '(images to label)' : '(seed images)'} `, ui.selection.size ? h('button', { class: 'ghost', onclick: () => { ui.selection.clear(); render(); } }, 'clear') : null),
        classes().map((c, i) => h('button', { class: 'classbtn', style: { background: color(c) }, onclick: () => assign(c) }, h('span', {}, `Label as ${c}`), h('kbd', {}, i + 1))),
        h('button', { class: 'btn small', onclick: () => assign(null) }, 'Remove manual label'),
        h('hr'),
        h('button', {
          class: 'btn primary', style: { width: '100%' }, disabled: !!ui.busy || !counts.manual || !nFeat,
          onclick: () => act('Learning rules', async () => { const s = await api('POST', '/api/learn'); ui.filter = 'recommended'; ui.draft = null; return s; }),
        }, hasRules ? 'Update rules' : 'Learn rules'),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, 'Induces rules (FOIL), applies them to all images, evaluates on the holdout set and suggests images to label next.'),
      ),
      h('div', { class: 'panel' }, h('h3', {}, 'Holdout accuracy'), accuracyPanel(S.ruleAccuracy, prev)),
      historyPanel(),
    ),
    h('div', {},
      h('div', { class: 'tabs2' }, filters.map(([k, l]) => h('button', { class: ui.filter === k ? 'active' : '', onclick: () => { ui.filter = k; render(); } }, l))),
      ui.filter === 'recommended' && S.recommendedImages.length ? h('p', { class: 'small muted' }, 'Informative (conflicting, uncovered or low-confidence) and mutually diverse images.') : null,
      imgs.length
        ? h('div', { class: 'gallery' },
            imgs.map((im) => {
              const a = S.autoLabels[im.id], m = S.manualLabels[im.id], r = rec.get(im.id);
              return h('div', { class: `card${ui.selection.has(im.id) ? ' sel' : ''}`, onclick: (e) => onCard(e, im.id), ondblclick: () => showFeatures(im.id), title: 'click to select · double-click for details' },
                h('img', { src: im.url, loading: 'lazy' }),
                r ? h('span', { class: 'rec', title: r.reason }, '★ suggested') : null,
                m && a && a.label !== m ? h('span', { class: 'wrong', title: 'rules disagree with your label' }, '≠') : null,
                h('div', { class: 'meta' },
                  m ? h('span', { class: 'badge manual', style: { background: color(m) }, title: 'manual label' }, `✎ ${m}`) : null,
                  a ? (a.label ? h('span', { class: 'badge auto', style: { color: color(a.label), borderColor: color(a.label) }, title: `rule label, confidence ${pct(a.confidence)}` }, `⚙ ${a.label}${a.firing.length > 1 ? ' ⚠' : ''}`) : h('span', { class: 'badge none', title: 'no rule fires' }, '⚙ ?')) : null,
                  !S.visualFeatures[im.id] ? h('span', { class: 'badge none' }, 'no features') : null,
                  r ? h('span', { class: 'small muted', style: { width: '100%' } }, r.reason) : null,
                ),
              );
            }),
          )
        : h('div', { class: 'panel empty' }, 'No images in this filter.'),
    ),
    h('div', { class: 'sticky' },
      h('div', { class: 'panel' },
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, 'Rules'), h('span', { style: { flex: 1 } }), S.rules.length ? h('button', { class: 'btn small', onclick: () => setTab('rules') }, 'Edit rules →') : null),
        rulesSummary(),
      ),
    ),
  );
}

// ---------- process 4: Rule editor ----------
function ensureDraft() {
  if (!ui.draft) {
    ui.draft = structuredClone(S.rules);
    ui.draftBanned = [...S.banned];
    ui.dirty = false;
    ui.text = S.rules.map((r) => `${r.locked ? '@locked ' : ''}${fmtClause(r)}`).join('\n');
  }
}
function edit(fn) {
  fn();
  ui.dirty = true;
  render();
}
function varsIn(clause) {
  const s = [];
  for (const l of clause.body) for (const a of l.args) if (a !== '_' && !s.includes(a)) s.push(a);
  return s;
}
function freshVar(clause) {
  return VARS.find((v) => v !== '_' && !varsIn(clause).includes(v)) ?? 'X';
}
function newLiteral(clause, pred) {
  const ar = arityOf(pred);
  const vs = varsIn(clause);
  if (ar === 0) return { pred, args: [], neg: false };
  if (ar === 1) return { pred, args: [freshVar(clause)], neg: false };
  return { pred, args: [vs[0] ?? 'X', vs[1] ?? (vs[0] === 'Y' ? 'X' : 'Y')], neg: false };
}
function signature(c) {
  const map = new Map();
  const ren = (a) => (a === '_' ? '_' : (map.has(a) || map.set(a, `V${map.size}`), map.get(a)));
  return `${c.head} :- ${c.body.map((l) => fmtLit({ ...l, args: l.args.map(ren) })).sort().join(', ')}`;
}

let dragged = null; // {ci, li}
function literalChip(clause, ci, l, li, sal) {
  const preds = predicates();
  return h('div', {
      class: `lit${l.neg ? ' neg' : ''}`, draggable: 'true',
      ondragstart: (e) => { dragged = { ci, li }; e.dataTransfer.effectAllowed = 'move'; },
    },
    h('button', { class: 'ghost', title: 'toggle negation', onclick: () => edit(() => (l.neg = !l.neg)) }, l.neg ? 'not' : '¬'),
    h('select', {
        onchange: (e) => edit(() => {
          const ar = arityOf(e.target.value);
          l.pred = e.target.value;
          if (l.args.length !== ar) l.args = newLiteral(clause, l.pred).args;
        }),
      },
      ['object', 'attribute', 'relation', 'scene'].map((k) =>
        h('optgroup', { label: k }, preds.filter((p) => p.kind === k).map((p) => h('option', { value: p.name, selected: p.name === l.pred }, p.name))),
      ),
    ),
    l.args.length ? '(' : '',
    l.args.map((a, ai) => [
      ai ? ',' : '',
      h('select', { onchange: (e) => edit(() => (l.args[ai] = e.target.value)) }, VARS.map((v) => h('option', { value: v, selected: v === a }, v))),
    ]),
    l.args.length ? ')' : '',
    sal != null && !ui.dirty
      ? h('span', { class: 'sal', title: `saliency ${sal >= 0 ? '+' : ''}${sal}: drop in clause F1 when this literal is removed` },
          h('div', { style: sal >= 0 ? { width: `${Math.min(50, sal * 100)}%`, background: 'var(--good)' } : { width: `${Math.min(50, -sal * 100)}%`, left: 'auto', right: '50%', background: 'var(--bad)' } }))
      : null,
    h('button', { class: 'ghost', title: 'move left', onclick: () => edit(() => li > 0 && clause.body.splice(li - 1, 0, clause.body.splice(li, 1)[0])) }, '‹'),
    h('button', { class: 'ghost', title: 'move right', onclick: () => edit(() => li < clause.body.length - 1 && clause.body.splice(li + 1, 0, clause.body.splice(li, 1)[0])) }, '›'),
    h('button', { class: 'ghost', title: 'remove literal', onclick: () => edit(() => clause.body.splice(li, 1)) }, '×'),
  );
}

function clauseCard(c, ci) {
  const imp = S.predicateImportance?.literals?.[c.id];
  const sameClass = ui.draft.map((x, i) => [x, i]).filter(([x]) => x.head === c.head).map(([, i]) => i);
  const pos = sameClass.indexOf(ci);
  return h('div', {
      class: `clause${ui.focus === ci ? ' focus' : ''}${c.locked ? ' locked' : ''}`,
      onclick: (e) => { if (ui.focus !== ci && !['SELECT', 'BUTTON', 'OPTION'].includes(e.target.tagName)) { ui.focus = ci; render(); } },
      ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('dragover'); },
      ondragleave: (e) => e.currentTarget.classList.remove('dragover'),
      ondrop: (e) => {
        e.preventDefault();
        if (!dragged || dragged.ci === ci) return;
        edit(() => { const [l] = ui.draft[dragged.ci].body.splice(dragged.li, 1); c.body.push(l); });
        dragged = null;
      },
    },
    h('div', { class: 'clause-head' },
      h('code', { class: 'tok-head' }, `${c.head} :-`),
      h('span', { class: 'muted' }, c.stats ? `covers +${c.stats.p} −${c.stats.n} of labeled images` : 'new clause'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn small', title: 'move clause up (rule order breaks ties)', disabled: pos <= 0, onclick: () => edit(() => { const j = sameClass[pos - 1]; [ui.draft[j], ui.draft[ci]] = [ui.draft[ci], ui.draft[j]]; }) }, '▲'),
      h('button', { class: 'btn small', disabled: pos >= sameClass.length - 1, onclick: () => edit(() => { const j = sameClass[pos + 1]; [ui.draft[j], ui.draft[ci]] = [ui.draft[ci], ui.draft[j]]; }) }, '▼'),
      h('button', { class: 'btn small', title: 'locked clauses are kept when rules are re-learned', onclick: () => edit(() => (c.locked = !c.locked)) }, c.locked ? '🔒 locked' : '🔓 lock'),
      h('button', { class: 'btn small', title: 'remove and never re-learn this clause', onclick: () => edit(() => { ui.draftBanned.push(signature(c)); ui.draft.splice(ci, 1); ui.focus = null; }) }, '⛔ ban'),
      h('button', { class: 'btn small', title: 'delete clause', onclick: () => edit(() => { ui.draft.splice(ci, 1); ui.focus = null; }) }, '🗑'),
    ),
    h('div', { class: 'lits' },
      c.body.map((l, li) => literalChip(c, ci, l, li, imp?.[li])),
      h('button', { class: 'btn small', onclick: () => edit(() => c.body.push(newLiteral(c, predicates()[0].name))) }, '+ literal'),
    ),
  );
}

function renderRules() {
  if (!S.history.length) return h('div', { class: 'panel empty' }, 'Learn rules in "Label & learn" first.');
  ensureDraft();
  if (!S.predicateImportance && !ui.busy) setTimeout(() => act('Ranking predicates', () => api('POST', '/api/importance')), 0);
  const prev = S.history.length > 1 ? S.history[S.history.length - 2].accuracy : null;
  const focusClass = ui.focus != null ? ui.draft[ui.focus]?.head : classes()[0];
  const palette = S.predicateImportance?.palette?.[focusClass] ?? [];
  const maxGain = Math.max(0.001, ...palette.map((p) => p.gain));

  const preview = () =>
    act('Applying rules', async () => {
      const body = ui.textMode ? { text: ui.text, banned: ui.draftBanned } : { rules: ui.draft, banned: ui.draftBanned };
      const s = await api('POST', '/api/rules/preview', body);
      ui.draft = null;
      ui.focus = null;
      toast('Rules applied — accuracy updated');
      return s;
    });

  return h('div', { class: 'layout-rules' },
    h('div', {},
      h('div', { class: 'panel' },
        h('div', { class: 'row' },
          h('h2', { style: { margin: 0 } }, 'Visual rule editor'),
          ui.dirty ? h('span', { class: 'badge', style: { background: '#fff3d6' } }, 'unsaved edits') : null,
          h('span', { style: { flex: 1 } }),
          h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: ui.textMode, onchange: (e) => {
            ui.textMode = e.target.checked;
            if (ui.textMode) ui.text = ui.draft.map((r) => `${r.locked ? '@locked ' : ''}${fmtClause(r)}`).join('\n');
            render();
          } }), ' text mode'),
          h('button', { class: 'btn', disabled: !ui.dirty, onclick: () => { ui.draft = null; ui.focus = null; render(); } }, 'Discard edits'),
          h('button', { class: 'btn primary', disabled: !!ui.busy, onclick: preview }, 'Preview: apply & evaluate'),
        ),
        h('div', { class: 'grid2', style: { marginTop: '10px' } },
          h('div', {}, h('h3', {}, `Holdout accuracy (v${S.history.at(-1).version}${prev ? ', change vs previous round' : ''})`), accuracyPanel(S.ruleAccuracy, prev)),
          h('div', { class: 'small muted' },
            h('h3', {}, 'How rules work'),
            'An image gets a class when all literals of one of the class clauses hold for distinct objects in it. ',
            'If clauses of several classes fire, the clause with the highest Laplace precision on your labels wins. ',
            'Drag a literal onto another clause to move it. Green/red bars show each literal’s saliency. ',
            'Locked clauses survive "Update rules"; banned clauses are never re-learned.',
          ),
        ),
      ),
      ui.textMode
        ? h('div', { class: 'panel' },
            h('p', { class: 'small muted' }, 'One clause per line: class :- pred(X), rel(X, Y), not pred(_). Prefix with @locked to lock.'),
            h('textarea', { style: { minHeight: '300px' }, oninput: (e) => { ui.text = e.target.value; ui.dirty = true; } }, ui.text),
          )
        : classes().map((cls) =>
            h('div', { class: 'panel' },
              h('div', { class: 'row' },
                h('h2', { style: { color: color(cls), margin: 0 } }, cls),
                S.ruleAccuracy?.perClass[cls] ? h('span', { class: 'small muted' }, `accuracy ${pct(S.ruleAccuracy.perClass[cls].recall)} · precision ${pct(S.ruleAccuracy.perClass[cls].precision)}`) : null,
                h('span', { style: { flex: 1 } }),
                h('button', { class: 'btn small', onclick: () => edit(() => { ui.draft.push({ id: `n${Date.now()}`, head: cls, body: [], locked: false }); ui.focus = ui.draft.length - 1; }) }, '+ clause'),
              ),
              ui.draft.map((c, ci) => (c.head === cls ? clauseCard(c, ci) : null)),
              ui.draft.some((c) => c.head === cls) ? null : h('div', { class: 'small muted' }, 'No clauses: images are never labeled ' + cls + '.'),
            ),
          ),
    ),
    h('div', { class: 'sticky' },
      h('div', { class: 'panel' },
        h('h2', {}, 'Predicates ranked for ', h('span', { style: { color: color(focusClass) } }, focusClass ?? '—')),
        h('p', { class: 'small muted' }, ui.focus != null ? 'Click a predicate to add it to the focused clause.' : 'Click a clause to focus it, then click a predicate to add it.'),
        palette.length
          ? palette.slice(0, 15).map((p) =>
              h('div', { class: 'palette-item', title: `information gain ${p.gain} · present in ${pct(p.freqInClass)} of labeled ${focusClass}`, onclick: () => ui.focus != null && edit(() => ui.draft[ui.focus].body.push(newLiteral(ui.draft[ui.focus], p.pred))) },
                h('span', { class: 'formal', style: { margin: 0, padding: '1px 4px' } }, p.literal),
                h('span', { class: 'track' }, h('div', { style: { width: pct(p.gain / maxGain) } })),
                h('span', {}, '+'),
              ),
            )
          : h('div', { class: 'small muted' }, ui.busy ? 'ranking…' : 'no ranking yet'),
      ),
      h('div', { class: 'panel' },
        h('h3', {}, 'Banned clauses'),
        ui.draftBanned.length
          ? ui.draftBanned.map((b, i) => h('div', { class: 'row small' }, h('code', { class: 'rule', style: { flex: 1 } }, b), h('button', { class: 'btn small', onclick: () => edit(() => ui.draftBanned.splice(i, 1)) }, 'unban')))
          : h('div', { class: 'small muted' }, 'none'),
      ),
      historyPanel(),
    ),
  );
}

// ---------- shell ----------
function setTab(t) {
  ui.tab = t;
  location.hash = t;
  render();
}
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  document.getElementById('status').replaceChildren(ui.busy ? h('span', {}, h('span', { class: 'spinner' }), ` ${ui.busy}…`) : S?.job?.status === 'running' ? `extracting ${S.job.done}/${S.job.total}` : '');
  if (!S) return;
  const view = document.getElementById('view');
  const y = window.scrollY;
  const active = document.activeElement;
  if (ui.tab === 'setup' && view.contains(active) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && polling) return; // don't clobber typing while polling
  view.replaceChildren(ui.tab === 'setup' ? renderSetup() : ui.tab === 'label' ? renderLabel() : renderRules());
  window.scrollTo(0, y);
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
document.addEventListener('keydown', (e) => {
  if (ui.tab !== 'label' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= classes().length) assign(classes()[n - 1]);
  if (e.key === 'Escape') { ui.selection.clear(); render(); }
});

(async () => {
  S = await api('GET', '/api/state');
  render();
  if (S.job?.status === 'running') poll();
})();
