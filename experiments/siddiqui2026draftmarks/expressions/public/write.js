// Process 1: human specify -> model_1 generate~ -> human modify -> tool_1 extract (server).
import { api, escapeHtml, showTab } from './app.js';

const $ = (id) => document.getElementById(id);
let draftEl, backdropEl;
let prevValue = '';
let origins = []; // one origin per character: 'h' or an ai_output id ('O1', …)
let outputs = []; // ai_output_*
let prompts = new Map(); // prompt_* by id
let pendingOrigin = null; // origin for the next inserted text (set by insert / paste of AI text)
let saveTimer = null;

function toRuns(arr) {
  const runs = [];
  for (const o of arr) {
    const last = runs[runs.length - 1];
    if (last && last[1] === o) last[0]++;
    else runs.push([1, o]);
  }
  return runs;
}
function fromRuns(runs, length) {
  const out = [];
  for (const [n, o] of runs || []) for (let i = 0; i < n; i++) out.push(o);
  while (out.length < length) out.push('h');
  out.length = length;
  return out;
}

/** Track provenance of an edit by diffing the previous and new text (common prefix / suffix). */
function trackChange(newValue, insertOrigin) {
  const a = prevValue;
  const b = newValue;
  let p = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const insertedLen = b.length - p - s;
  origins = [...origins.slice(0, p), ...Array(insertedLen).fill(insertOrigin || 'h'), ...origins.slice(a.length - s)];
  prevValue = b;
}

function renderBackdrop() {
  let html = '';
  let i = 0;
  const v = draftEl.value;
  while (i < v.length) {
    let j = i;
    while (j < v.length && origins[j] === origins[i]) j++;
    const chunk = escapeHtml(v.slice(i, j));
    html += origins[i] === 'h' ? chunk : `<mark title="From assistant (${origins[i]})">${chunk}</mark>`;
    i = j;
  }
  backdropEl.innerHTML = html + '\n';
  backdropEl.scrollTop = draftEl.scrollTop;
}

function scheduleSave() {
  $('save-state').textContent = 'Editing…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await api('PUT', '/api/doc', { draft: draftEl.value, origins: toRuns(origins) });
      $('save-state').textContent = 'Saved';
    } catch (e) {
      $('save-state').textContent = 'Not saved: ' + e.message;
    }
  }, 600);
}

/** human modify: put AI text into the draft, replacing the current selection (or at the cursor). */
function insertOutput(output, replaceSelection) {
  const start = draftEl.selectionStart;
  const end = replaceSelection ? draftEl.selectionEnd : start;
  draftEl.focus();
  draftEl.setRangeText(output.text, start, end, 'end');
  // Exact bookkeeping (setRangeText fires no input event).
  origins = [...origins.slice(0, start), ...Array(output.text.length).fill(output.id), ...origins.slice(end)];
  prevValue = draftEl.value;
  renderBackdrop();
  scheduleSave();
}

function renderOutputs() {
  const box = $('outputs');
  box.innerHTML = '';
  for (const o of [...outputs].reverse()) {
    const p = prompts.get(o.promptId);
    const used = origins.includes(o.id);
    const card = document.createElement('div');
    card.className = 'output-card';
    card.innerHTML = `
      <div class="p"><span class="badge">${o.id}</span> <b>${escapeHtml(p ? p.text : '')}</b>${used ? ' <span class="badge">in draft</span>' : ''}</div>
      <div class="t">${escapeHtml(o.text)}</div>
      <div class="actions">
        <button class="small" data-a="insert">Insert at cursor</button>
        <button class="small" data-a="replace">Replace selection</button>
        <button class="small ghost" data-a="copy">Copy</button>
        <button class="small ghost" data-a="regen">Regenerate</button>
      </div>`;
    card.querySelector('[data-a=insert]').onclick = () => { insertOutput(o, false); renderOutputs(); };
    card.querySelector('[data-a=replace]').onclick = () => { insertOutput(o, true); renderOutputs(); };
    card.querySelector('[data-a=copy]').onclick = () => navigator.clipboard.writeText(o.text);
    card.querySelector('[data-a=regen]').onclick = () => generate(p ? p.text : '');
    box.appendChild(card);
  }
}

/** human specify -> model_1 generate~ */
async function generate(promptText) {
  if (!promptText.trim()) return;
  const btn = $('ask');
  btn.disabled = true;
  $('gen-status').textContent = 'Generating…';
  $('gen-status').classList.remove('error');
  const placeholder = document.createElement('div');
  placeholder.className = 'output-card loading';
  placeholder.innerHTML = `<div class="p"><b>${escapeHtml(promptText)}</b></div><div class="t">The assistant is writing…</div>`;
  $('outputs').prepend(placeholder);
  try {
    const { prompt, output } = await api('POST', '/api/generate', { prompt: promptText, draft: draftEl.value });
    prompts.set(prompt.id, prompt);
    outputs.push(output);
    $('gen-status').textContent = '';
    $('prompt').value = '';
  } catch (e) {
    $('gen-status').textContent = e.message;
    $('gen-status').classList.add('error');
  } finally {
    btn.disabled = false;
    renderOutputs();
  }
}

/** tool_1 extract (server) on publish. */
async function publish() {
  clearTimeout(saveTimer);
  const btn = $('publish');
  btn.disabled = true;
  try {
    const { history } = await api('POST', '/api/publish', { draft: draftEl.value, origins: toRuns(origins) });
    const segs = history.nodes.filter((n) => n.type === 'segment');
    const aiChars = segs.filter((s) => s.kind === 'ai').reduce((n, s) => n + (s.end - s.start), 0);
    const used = history.nodes.filter((n) => n.type === 'output' && n.used);
    const revised = used.filter((n) => n.revised).length;
    const pct = history.draftLength ? Math.round((100 * aiChars) / history.draftLength) : 0;
    const r = $('publish-result');
    r.classList.remove('hidden');
    r.innerHTML = `Published. Editor history: ${history.nodes.filter((n) => n.type === 'prompt').length} prompts,
      ${used.length} AI outputs in the draft (${revised} revised), ${pct}% of characters from the assistant.
      <button class="small" id="go-read">Open reader view →</button>`;
    $('go-read').onclick = () => showTab('read');
    $('save-state').textContent = 'Published';
  } catch (e) {
    alert(e.message);
  } finally {
    btn.disabled = false;
  }
}

export function initWrite(doc) {
  draftEl = $('draft');
  backdropEl = $('backdrop');
  draftEl.value = doc.draft;
  prevValue = doc.draft;
  origins = fromRuns(doc.origins, doc.draft.length);
  outputs = doc.outputs;
  prompts = new Map(doc.prompts.map((p) => [p.id, p]));

  draftEl.addEventListener('input', () => {
    trackChange(draftEl.value, pendingOrigin);
    pendingOrigin = null;
    renderBackdrop();
    scheduleSave();
  });
  // Pasting text copied from an assistant output keeps its AI provenance.
  draftEl.addEventListener('paste', (e) => {
    const text = (e.clipboardData?.getData('text') || '').trim();
    const hit = text && [...outputs].reverse().find((o) => o.text.trim() === text || (text.length >= 20 && o.text.includes(text)));
    pendingOrigin = hit ? hit.id : null;
  });
  draftEl.addEventListener('scroll', () => (backdropEl.scrollTop = draftEl.scrollTop));
  $('prompt-form').addEventListener('submit', (e) => {
    e.preventDefault();
    generate($('prompt').value);
  });
  $('prompt').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate($('prompt').value);
  });
  $('publish').addEventListener('click', publish);
  renderBackdrop();
  renderOutputs();
}
