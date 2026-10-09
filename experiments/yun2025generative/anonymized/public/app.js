// System X client. Each handler is named after the design process it triggers.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PALETTE = ['#4E79A7', '#F28E2B', '#59A14F', '#E15759', '#B07AA1', '#76B7B2', '#EDC948', '#9C755F', '#FF9DA7', '#BAB0AC'];

const ui = {
  documents: [], // r1*
  summaries: {}, // r2*
  selection: new Set(), // r15*
  maps: [], // r14 versions
  mapVersion: null,
  mapAnswers: {}, // version -> r19[]
  records: [], // r21*
  analyses: [],
  anaVersion: null,
  highlight: null, // {doc_id, quote}
};

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error);
  return j.result;
}

/** Run a (possibly generative) step with loading state on its button. */
async function busy(btn, label, fn) {
  const buttons = [...document.querySelectorAll('button')];
  const old = btn.innerHTML;
  const t0 = Date.now();
  btn.classList.add('loading');
  buttons.forEach((b) => (b.disabled = true));
  const tick = setInterval(() => (btn.innerHTML = `${label}… ${Math.round((Date.now() - t0) / 1000)}s`), 250);
  $('#status').textContent = `${label}…`;
  try {
    await fn();
    $('#status').textContent = `${label} done in ${((Date.now() - t0) / 1000).toFixed(1)}s`;
  } catch (e) {
    $('#status').textContent = '';
    alert(`${label} failed: ${e.message}`);
  } finally {
    clearInterval(tick);
    btn.innerHTML = old;
    btn.classList.remove('loading');
    buttons.forEach((b) => (b.disabled = false));
  }
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.tabpane').forEach((p) => (p.hidden = p.id !== `tab-${t.dataset.tab}`));
}));

// ---------------------------------------------------------------- r1* loading
async function setDocuments(docs) {
  ui.documents = await api('/api/documents', { documents: docs });
  ui.summaries = {};
  ui.selection.clear();
  ui.maps = [];
  ui.mapVersion = null;
  renderDocs();
  renderMap();
  $('#p2-out').innerHTML = '';
}

$('#load-sample').onclick = async () => setDocuments((await (await fetch('/api/sample')).json()).documents);
$('#toggle-paste').onclick = () => ($('#paste-box').hidden = !$('#paste-box').hidden);
$('#paste-load').onclick = () => {
  const parts = $('#paste-text').value.split(/^\s*---\s*$/m).map((p) => p.trim()).filter(Boolean);
  setDocuments(parts.map((p, i) => { const [first, ...rest] = p.split('\n'); return { id: `d${i + 1}`, title: first.slice(0, 120), text: rest.join('\n').trim() || first }; }));
};
$('#upload').onchange = async (e) => {
  const docs = [];
  for (const f of e.target.files) {
    const text = await f.text();
    if (f.name.endsWith('.json')) {
      const j = JSON.parse(text);
      (Array.isArray(j) ? j : j.documents || []).forEach((d) => docs.push(d));
    } else docs.push({ title: f.name.replace(/\.(txt|md)$/, ''), text });
  }
  setDocuments(docs.map((d, i) => ({ ...d, id: d.id || `d${i + 1}` })));
  e.target.value = '';
};

function renderDocs() {
  $('#doc-count').textContent = ui.documents.length ? `${ui.documents.length} loaded` : '';
  $('#sel-count').textContent = `(${ui.selection.size} selected)`;
  $('#doc-list').innerHTML = ui.documents.map((d) => {
    let body = esc(d.text);
    if (ui.highlight?.doc_id === d.id) {
      const q = esc(ui.highlight.quote);
      body = body.replace(q, `<mark>${q}</mark>`);
    }
    return `<li id="doc-${d.id}" class="${ui.selection.has(d.id) ? 'selected' : ''} ${ui.highlight?.doc_id === d.id ? 'flash' : ''}">
      <label class="doc-head"><input type="checkbox" data-id="${d.id}" ${ui.selection.has(d.id) ? 'checked' : ''}/> <b>${esc(d.title)}</b> <small class="muted">${d.id}</small></label>
      ${ui.summaries[d.id] ? `<p class="summary"><span class="tag">summary</span> ${esc(ui.summaries[d.id])}</p>` : ''}
      <details ${ui.highlight?.doc_id === d.id ? 'open' : ''}><summary>Full text</summary><p class="fulltext">${body}</p></details>
    </li>`;
  }).join('');
  document.querySelectorAll('#doc-list input[type=checkbox]').forEach((c) => (c.onchange = () => toggleSelect(c.dataset.id)));
}

// ---------------------------------------------------------------- P4 [human select] → r15*
function toggleSelect(id) {
  ui.selection.has(id) ? ui.selection.delete(id) : ui.selection.add(id);
  renderDocs();
  renderMap();
}
$('#select-all').onclick = () => { ui.documents.forEach((d) => ui.selection.add(d.id)); renderDocs(); renderMap(); };
$('#select-none').onclick = () => { ui.selection.clear(); renderDocs(); renderMap(); };

// ---------------------------------------------------------------- P1
$('#p1-run').onclick = (e) => busy(e.currentTarget, 'Summarizing', async () => {
  ui.summaries = await api('/api/p1/summarize');
  renderDocs();
});

// ---------------------------------------------------------------- P2
$('#p2-form').onsubmit = (e) => {
  e.preventDefault();
  const question = $('#p2-q').value.trim();
  if (!question) return;
  busy(e.submitter || $('#p2-form button'), 'Answering', async () => {
    const r = await api('/api/p2/ask', { question });
    renderAnswer(r);
  });
};

function renderAnswer(r) {
  const cites = r.citations;
  let answer = esc(r.answer).replace(/\[([^\]\s]+#\d+)\]/g, (m, pid) => `<a href="#" class="cite" data-pid="${esc(pid)}">${esc(pid)}</a>`);
  $('#p2-out').innerHTML = `
    <div class="answer"><p class="q">${esc(r.question)}</p><p>${answer.replace(/\n/g, '<br>')}</p>
      <button class="secondary small" id="p2-regen">Regenerate</button></div>
    <h3>Citations <small class="muted">${cites.length} verified${r.rejectedCitations ? `, ${r.rejectedCitations} rejected (quote not found in passage)` : ''}</small></h3>
    <ul class="cites">${cites.map((c, i) => `<li><a href="#" class="cite-quote" data-i="${i}">“${esc(c.quote)}”</a><br><small class="muted">${esc(c.title)} · ${esc(c.passage_id)}</small></li>`).join('')}</ul>
    <details><summary>Retrieved passages (${r.passages.length})</summary>
      <ol class="passages">${r.passages.map((p) => `<li><small class="muted">${esc(p.passage_id)} · ${esc(p.title)} · similarity ${p.score}</small><p>${esc(p.text)}</p></li>`).join('')}</ol>
    </details>`;
  const show = (c) => { ui.highlight = { doc_id: c.doc_id, quote: c.quote }; renderDocs(); document.getElementById(`doc-${c.doc_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  document.querySelectorAll('.cite-quote').forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); show(cites[a.dataset.i]); }));
  document.querySelectorAll('a.cite').forEach((a) => (a.onclick = (ev) => {
    ev.preventDefault();
    const c = cites.find((x) => x.passage_id === a.dataset.pid);
    if (c) show(c); else { const p = r.passages.find((x) => x.passage_id === a.dataset.pid); if (p) show({ doc_id: p.doc_id, quote: '' }); }
  }));
  $('#p2-regen').onclick = (ev) => busy(ev.currentTarget, 'Answering', async () => renderAnswer(await api('/api/p2/ask', { question: r.question })));
}

// ---------------------------------------------------------------- P3
$('#p3-run').onclick = (e) => busy(e.currentTarget, 'Building topic map', async () => {
  const entry = await api('/api/p3/map', { k: $('#p3-k').value || undefined });
  ui.maps.push(entry);
  ui.mapVersion = entry.version;
  renderMap();
});

// ---------------------------------------------------------------- P4 [human specify] → r16*, then build
$('#p4-run').onclick = (e) => {
  const themes = $('#p4-themes').value.split('\n').map((t) => t.trim()).filter(Boolean);
  if (!ui.selection.size) return alert('Select documents first (checkboxes or click dots on the map).');
  if (!themes.length) return alert('Enter at least one theme.');
  busy(e.currentTarget, 'Building themed map', async () => {
    const entry = await api('/api/p4/theme-map', { selection: [...ui.selection].map((doc_id) => ({ doc_id })), themes });
    ui.maps.push(entry);
    ui.mapVersion = entry.version;
    renderMap();
  });
};

function renderMap() {
  const entry = ui.maps.find((m) => m.version === ui.mapVersion);
  $('#map-versions').innerHTML = ui.maps.length > 0 ? 'Versions: ' + ui.maps.map((m) => `<button class="ver ${m.version === ui.mapVersion ? 'active' : ''}" data-v="${m.version}">v${m.version} · ${m.kind}</button>`).join('') : '';
  document.querySelectorAll('#map-versions .ver').forEach((b) => (b.onclick = () => { ui.mapVersion = Number(b.dataset.v); renderMap(); }));
  $('#p5-form').hidden = !entry;
  if (!entry) {
    $('#map-wrap').innerHTML = '<p class="muted empty">Build a map to see topics laid out by similarity. Click a document dot to select it.</p>';
    $('#map-overview').innerHTML = $('#map-topics').innerHTML = $('#p5-answers').innerHTML = '';
    return;
  }
  const m = entry.map;
  let svg = `<svg viewBox="0 0 ${m.width} ${m.height}" class="map">`;
  m.topics.forEach((t, i) => {
    const c = PALETTE[i % PALETTE.length];
    svg += `<g class="topic"><circle cx="${t.x}" cy="${t.y}" r="${t.r}" fill="${c}" fill-opacity="0.13" stroke="${c}" stroke-width="2"><title>${esc(t.summary)}</title></circle>
      <text x="${t.x}" y="${t.y - t.r * 0.55}" text-anchor="middle" class="tlabel">${esc(t.label)}</text></g>`;
  });
  m.docs.forEach((d) => {
    const c = PALETTE[d.topic % PALETTE.length];
    const sel = ui.selection.has(d.doc_id);
    svg += `<g class="docpt" data-id="${d.doc_id}"><circle cx="${d.x}" cy="${d.y}" r="${sel ? 8 : 6}" fill="${sel ? '#111' : c}" stroke="#fff" stroke-width="1.5"><title>${esc(d.title)}</title></circle></g>`;
  });
  $('#map-wrap').innerHTML = svg + '</svg>';
  document.querySelectorAll('.docpt').forEach((g) => (g.onclick = () => toggleSelect(g.dataset.id)));
  const extra = entry.kind === 'themed' ? `<p class="muted">Themes: ${entry.themes.map(esc).join(', ')} · ${entry.selection.length} selected documents</p>` : '';
  $('#map-overview').innerHTML = `<h3>Overview</h3>${extra}<p>${esc(entry.overview)}</p>`;
  $('#map-topics').innerHTML = `<ul class="topics">${entry.topics.map((t, i) => `<li><span class="sw" style="background:${PALETTE[i % PALETTE.length]}"></span><b>${esc(t.label)}</b> <small class="muted">${t.doc_ids.length} docs</small><br>${esc(t.summary)}</li>`).join('')}</ul>`;
  const answers = ui.mapAnswers[entry.version] || [];
  $('#p5-answers').innerHTML = answers.map((a) => `<div class="answer"><p class="q">${esc(a.question)}</p><p>${esc(a.answer)}</p></div>`).reverse().join('');
}

// ---------------------------------------------------------------- P5
$('#p5-form').onsubmit = (e) => {
  e.preventDefault();
  const question = $('#p5-q').value.trim();
  if (!question) return;
  busy(e.submitter || $('#p5-form button'), 'Reading map', async () => {
    const r = await api('/api/p5/ask-map', { version: ui.mapVersion, question });
    (ui.mapAnswers[r.version] ||= []).push(r);
    renderMap();
  });
};

// ---------------------------------------------------------------- P6
$('#p6-form').onsubmit = (e) => {
  e.preventDefault();
  const query = $('#p6-q').value.trim();
  if (!query) return;
  busy(e.submitter || $('#p6-form button'), 'Searching', async () => {
    ui.records = await api('/api/p6/search', { query, max: Number($('#p6-max').value) });
    ui.analyses = [];
    ui.anaVersion = null;
    renderRecords();
    renderAnalysis();
  });
};

function renderRecords() {
  $('#rec-count').textContent = `${ui.records.length} papers`;
  $('#rec-list').innerHTML = ui.records.map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener"><b>${esc(r.title)}</b></a>
    <br><small class="muted">${esc(r.authors.slice(0, 3).join(', '))}${r.authors.length > 3 ? ' et al.' : ''} · ${r.year} · ${esc(r.category)}</small>
    <details><summary>Abstract</summary><p>${esc(r.abstract)}</p></details></li>`).join('');
}

// ---------------------------------------------------------------- P7 / P8
$('#p7-run').onclick = (e) => busy(e.currentTarget, 'Clustering & labeling', async () => {
  addAnalysis(await api('/api/p7/auto-label', { k: $('#lit-k').value || undefined }));
});
$('#p8-run').onclick = (e) => {
  const themes = $('#p8-themes').value.split('\n').map((t) => t.trim()).filter(Boolean);
  if (!themes.length) return alert('Enter at least one theme.');
  busy(e.currentTarget, 'Organizing by themes', async () => addAnalysis(await api('/api/p8/theme-label', { themes, k: $('#lit-k').value || undefined })));
};
function addAnalysis(a) { ui.analyses.push(a); ui.anaVersion = a.version; renderAnalysis(); }

const table = (t, cls = '') => `<table class="${cls}"><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${t.columns.map((c) => c === 'url' ? `<td><a href="${esc(r[c])}" target="_blank" rel="noopener">link</a></td>` : `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function renderAnalysis() {
  $('#ana-versions').innerHTML = ui.analyses.length ? 'Versions: ' + ui.analyses.map((a) => `<button class="ver ${a.version === ui.anaVersion ? 'active' : ''}" data-v="${a.version}">v${a.version} · ${a.kind}</button>`).join('') : '';
  document.querySelectorAll('#ana-versions .ver').forEach((b) => (b.onclick = () => { ui.anaVersion = Number(b.dataset.v); renderAnalysis(); }));
  const a = ui.analyses.find((x) => x.version === ui.anaVersion);
  if (!a) { $('#ana-out').innerHTML = '<p class="muted empty">Search first, then organize the results into a table and chart.</p>'; return; }
  $('#ana-out').innerHTML = `
    ${a.themes ? `<p class="muted">Themes: ${a.themes.map(esc).join(', ')}</p>` : ''}
    <h3>Papers per year by ${a.kind === 'themed' ? 'theme' : 'cluster label'}</h3>
    <div class="chart">${a.svg}</div>
    <h3>Summary table</h3>${table(a.pivot, 'pivot')}
    <h3>${a.kind === 'themed' ? 'Cluster → theme' : 'Clusters'}</h3>
    <ul class="clusters">${a.clusters.map((c) => `<li><b>${esc(c.label)}</b> <small class="muted">cluster ${c.cluster} · ${c.size} papers</small><br>${esc(c.description)}</li>`).join('')}</ul>
    <details><summary>All papers (${a.table.rows.length})</summary>${table(a.table, 'papers')}</details>`;
}

// restore server state on reload
(async () => {
  const s = await (await fetch('/api/state')).json();
  ui.documents = s.documents; ui.summaries = s.summaries; ui.maps = s.maps; ui.mapVersion = s.maps.at(-1)?.version ?? null;
  ui.records = s.records; ui.analyses = s.analyses; ui.anaVersion = s.analyses.at(-1)?.version ?? null;
  if (s.query) $('#p6-q').value = s.query;
  renderDocs(); renderMap(); renderRecords(); renderAnalysis();
  $('#status').textContent = `embeddings: ${s.embedding}`;
})();
