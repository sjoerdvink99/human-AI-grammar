// Client controller: human steps (specify / select / generate / modify) and view state.
import { renderOverview, renderFocus } from '/views.js';
import { extractPath, getIdea } from '/shared/ideaMap.js';
import { distanceBand } from '/shared/distance.js';

const $ = (sel) => document.querySelector(sel);

const state = {
  session: { designTask: '', ideaMap: null, finalSolution: null },
  overviewMode: 'tree',      // overview_mode (process 6)
  selectedId: null,          // ai_source / human_source / focused_idea / chosen_idea all refer to this
  focusedId: null,           // focused_idea (process 7) — non-null shows focus_view
  pending: [],               // in-flight generative steps
  creationMode: 'write',     // human_creation_mode (process 3)
  reasoningMode: 'refine',   // human_reasoning_mode (process 5)
  targetDistance: 0.5,       // target_distance (process 4)
  sidePanelMode: null,       // which derive form is open
};

const REASONING_HELP = {
  refine: 'Refine: keep the core of the idea and improve or vary one aspect of it.',
  adapt: 'Adapt: carry the principle of the idea over to a different mechanism or context.',
  reframe: 'Reframe: question the idea’s assumptions and turn it into something quite different.',
};

// ---------------------------------------------------------------------------- API
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Runs a (possibly generative) step with a visible pending state and error/retry. */
async function run(label, fn, { generative = false } = {}) {
  const item = { id: Math.random().toString(36).slice(2), label, generative };
  state.pending.push(item);
  renderPending();
  try {
    const data = await fn();
    state.session = data.session;
    render();
    return data;
  } catch (e) {
    toast(`${label} failed: ${e.message}`, 'error', generative ? () => run(label, fn, { generative }) : null);
    return null;
  } finally {
    state.pending = state.pending.filter((p) => p !== item);
    renderPending();
  }
}

// ---------------------------------------------------------------------------- Process 1
$('#task-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const designTask = $('#design-task').value.trim();
  if (!designTask) return toast('Describe the design task first.', 'error');
  if (state.session.ideaMap && !confirm('Generate a new idea map? The current map and final solution will be replaced.')) return;
  state.selectedId = null;
  state.focusedId = null;
  await run('Generating initial ideas', () => api('POST', '/api/task', { designTask }), { generative: true });
});

// ---------------------------------------------------------------------------- Process 2
document.querySelectorAll('.ai-req').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const request = btn.dataset.request; // new_creation_request
    const data = await run(`New ${request} AI idea`, () => api('POST', '/api/ideas/ai', { request }), { generative: true });
    if (data?.idea) { toast(`AI added “${data.idea.title}”`); select(data.idea.id); }
  });
});

// ---------------------------------------------------------------------------- Process 3
const dialog = $('#human-dialog');
const sketch = setupSketch($('#sketch'));
$('#add-human').addEventListener('click', () => {
  $('#human-form').reset();
  sketch.clear();
  setCreationMode('write');
  dialog.showModal();
});
$('#human-cancel').addEventListener('click', () => dialog.close());
$('#creation-mode').addEventListener('click', (e) => {
  const m = e.target.dataset?.mode;
  if (m) setCreationMode(m);
});
function setCreationMode(m) {
  state.creationMode = m;
  document.querySelectorAll('#creation-mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('#sketch-wrap').classList.toggle('hidden', m !== 'sketch');
  $('#desc-label').textContent = m === 'sketch' ? 'Caption (optional)' : 'Description';
}
$('#sketch-clear').addEventListener('click', () => sketch.clear());
$('#human-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const body = {
    mode: state.creationMode,
    title: f.get('title'),
    description: f.get('description'),
    sketch: state.creationMode === 'sketch' ? (sketch.isEmpty() ? null : sketch.toDataURL()) : null,
  };
  const data = await run('Adding your idea', () => api('POST', '/api/ideas/human', body));
  if (data?.idea) { dialog.close(); select(data.idea.id); }
});

// ---------------------------------------------------------------------------- Process 6
$('#overview-mode').addEventListener('click', (e) => {
  const m = e.target.dataset?.mode;
  if (!m) return;
  state.overviewMode = m;
  state.focusedId = null;
  document.querySelectorAll('#overview-mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  render();
});

$('#reset').addEventListener('click', async () => {
  if (!confirm('Clear the design task, the idea map and the final solution?')) return;
  state.selectedId = null; state.focusedId = null;
  await run('Reset', () => api('POST', '/api/reset'));
  $('#design-task').value = '';
});

// ---------------------------------------------------------------------------- selection
function select(id) {
  state.selectedId = id;
  state.sidePanelMode = null;
  if (state.focusedId) state.focusedId = id; // stay in focus mode, re-focus on the clicked card
  render();
}
$('#overview').addEventListener('click', () => { state.selectedId = null; render(); });

// ---------------------------------------------------------------------------- rendering
function render() {
  const { ideaMap, designTask } = state.session;
  if (document.activeElement !== $('#design-task') && designTask && !$('#design-task').value) {
    $('#design-task').value = designTask;
  }
  const hasMap = !!ideaMap;
  $('#empty').classList.toggle('hidden', hasMap);
  document.querySelectorAll('.ai-req, #add-human').forEach((b) => (b.disabled = !hasMap));
  if (state.selectedId && hasMap && !getIdea(ideaMap, state.selectedId)) state.selectedId = null;

  const svg = $('#overview');
  const focusEl = $('#focus-view');
  if (hasMap && state.focusedId && getIdea(ideaMap, state.focusedId)) {
    // Process 7: [tool_1 extract] -> focused_path, then [tool_1 translate] -> focus_view
    const focusedPath = extractPath(ideaMap, state.focusedId);
    svg.classList.add('hidden');
    focusEl.classList.remove('hidden');
    renderFocus(focusEl, focusedPath, {
      onSelect: (id) => select(id),
      onBack: () => { state.focusedId = null; render(); },
    });
  } else {
    state.focusedId = null;
    focusEl.classList.add('hidden');
    svg.classList.remove('hidden');
    if (hasMap) {
      renderOverview(svg, ideaMap, state.overviewMode, {
        selectedId: state.selectedId,
        finalId: state.session.finalSolution?.sourceId,
        onSelect: select,
      });
    } else {
      svg.innerHTML = '';
    }
  }
  renderSelected();
  renderFinal();
  const busy = state.pending.some((p) => p.label.startsWith('Generating initial'));
  $('#task-submit').disabled = busy;
}

function renderPending() {
  const el = $('#pending');
  el.innerHTML = '';
  for (const p of state.pending) {
    const c = document.createElement('span');
    c.className = 'chip';
    c.innerHTML = '<span class="spinner"></span>';
    c.append(document.createTextNode(p.label + '…'));
    el.append(c);
  }
  const busy = state.pending.some((p) => p.label.startsWith('Generating initial'));
  $('#task-submit').disabled = busy;
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false && c !== '') e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}

/** append, skipping null/false children */
function add(parent, ...kids) {
  for (const k of kids) if (k != null && k !== false && k !== '') parent.append(k);
}

function renderSelected() {
  const panel = $('#selected-panel');
  panel.innerHTML = '';
  panel.append(el('h3', {}, 'Selected idea'));
  const map = state.session.ideaMap;
  const idea = map && state.selectedId ? getIdea(map, state.selectedId) : null;
  if (!idea) {
    panel.append(el('p', { class: 'muted' }, map ? 'Click an idea on the map to inspect it, derive new ideas from it, focus on it, or choose it as the final solution.' : 'Generate an idea map first.'));
    return;
  }
  const isTask = idea.origin === 'root';
  const parent = idea.parentId ? getIdea(map, idea.parentId) : null;
  add(panel,
    el('div', { class: 'idea-title' }, isTask ? 'Design task' : idea.title),
    el('div', { class: 'badges' },
      el('span', { class: `badge ${idea.author}` }, idea.author === 'task' ? 'task' : idea.author === 'ai' ? 'AI' : 'Human'),
      !isTask && el('span', { class: 'badge' }, idea.origin),
      idea.mode && idea.mode !== 'initial' && el('span', { class: 'badge' }, idea.mode),
      idea.distance != null && el('span', { class: 'badge', title: idea.distanceKind === 'target' ? 'Distance the AI was asked to reach' : 'Distance measured between the source and this idea' },
        `${idea.distanceKind === 'target' ? 'target' : 'measured'} distance ${idea.distance.toFixed(2)} (${distanceBand(idea.distance)})`),
    ),
    parent && idea.origin === 'derived' && el('p', { class: 'muted' }, 'Derived from ',
      el('a', { href: '#', onclick: (e) => { e.preventDefault(); select(parent.id); } }, parent.origin === 'root' ? 'the design task' : `“${parent.title}”`)),
    idea.sketch && el('img', { class: 'idea-sketch', src: idea.sketch, alt: `Sketch: ${idea.title}` }),
    el('div', { class: 'idea-desc' }, idea.description),
  );

  // Action buttons
  panel.append(el('div', { class: 'row' },
    el('button', { onclick: () => { state.sidePanelMode = state.sidePanelMode === 'ai' ? null : 'ai'; renderSelected(); }, class: state.sidePanelMode === 'ai' ? 'ai-req on' : 'ai-req' }, 'Derive with AI'),
    el('button', { onclick: () => { state.sidePanelMode = state.sidePanelMode === 'human' ? null : 'human'; renderSelected(); }, class: 'human-btn' }, 'Derive yourself'),
    el('button', { onclick: () => { state.focusedId = idea.id; render(); } }, 'Focus on path'),
    !isTask && el('button', { onclick: () => chooseFinal(idea.id) }, 'Choose as final solution'),
  ));

  if (state.sidePanelMode === 'ai') panel.append(deriveAiForm(idea));
  if (state.sidePanelMode === 'human') panel.append(deriveHumanForm(idea));
}

// ---------------------------------------------------------------------------- Process 4
function deriveAiForm(idea) {
  const value = el('strong', {}, state.targetDistance.toFixed(2));
  const band = el('span', { class: 'muted' }, ` (${distanceBand(state.targetDistance)})`);
  const slider = el('input', {
    type: 'range', min: 0, max: 1, step: 0.05, value: state.targetDistance,
    'aria-label': 'Target distance',
    oninput: (e) => {
      state.targetDistance = Number(e.target.value);
      value.textContent = state.targetDistance.toFixed(2);
      band.textContent = ` (${distanceBand(state.targetDistance)})`;
    },
  });
  const btn = el('button', {
    class: 'primary',
    onclick: async () => {
      const sourceId = idea.id; // ai_source
      const targetDistance = state.targetDistance;
      const data = await run(`AI deriving from “${idea.origin === 'root' ? 'design task' : idea.title}”`,
        () => api('POST', '/api/ideas/derive-ai', { sourceId, targetDistance }), { generative: true });
      if (data?.idea) { toast(`AI derived “${data.idea.title}”`); select(data.idea.id); }
    },
  }, 'Generate derived idea');
  return el('div', { class: 'action' },
    el('h4', {}, 'Derive with AI'),
    el('div', { class: 'mode-help' }, 'How far should the new idea move away from this one?'),
    el('div', { class: 'slider-row' }, slider, el('span', {}, value, band)),
    el('div', { class: 'slider-scale' }, el('span', {}, 'near: a variation'), el('span', {}, 'far: a distant analogy')),
    el('div', { class: 'row' }, btn),
  );
}

// ---------------------------------------------------------------------------- Process 5
function deriveHumanForm(idea) {
  const help = el('div', { class: 'mode-help' }, REASONING_HELP[state.reasoningMode]);
  const seg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Reasoning mode' },
    ...Object.keys(REASONING_HELP).map((m) => el('button', {
      type: 'button', class: m === state.reasoningMode ? 'on' : '',
      onclick: (e) => {
        state.reasoningMode = m;
        seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target));
        help.textContent = REASONING_HELP[m];
      },
    }, m[0].toUpperCase() + m.slice(1))));
  const title = el('input', { maxlength: 120, placeholder: 'Title of your new idea' });
  const desc = el('textarea', { rows: 3, placeholder: 'Describe your idea' });
  const btn = el('button', {
    class: 'primary',
    onclick: async () => {
      const body = { sourceId: idea.id, mode: state.reasoningMode, title: title.value, description: desc.value };
      if (!body.title.trim() || !body.description.trim()) return toast('Give your idea a title and a description.', 'error');
      btn.disabled = true;
      const data = await run('Measuring distance of your idea', () => api('POST', '/api/ideas/derive-human', body), { generative: false });
      btn.disabled = false;
      if (data?.idea) {
        toast(`Added “${data.idea.title}”. Measured distance from its source: ${data.computedDistance.toFixed(2)} (${distanceBand(data.computedDistance)}).`);
        select(data.idea.id);
      }
    },
  }, 'Add and measure distance');
  return el('div', { class: 'action' },
    el('h4', {}, 'Derive yourself'),
    seg, help,
    el('label', {}, 'Title', title),
    el('label', {}, 'Description', desc),
    el('div', { class: 'row' }, btn),
  );
}

// ---------------------------------------------------------------------------- Process 8 & 9
async function chooseFinal(id) {
  if (state.session.finalSolution && !confirm('Replace the current final solution (and its edit history) with this idea?')) return;
  await run('Choosing final solution', () => api('POST', '/api/final', { ideaId: id }));
}

let finalDraft = null; // unsaved edits survive re-renders
function renderFinal() {
  const panel = $('#final-panel');
  const fs = state.session.finalSolution;
  panel.innerHTML = '';
  panel.append(el('h3', {}, 'Final solution'));
  if (!fs) {
    finalDraft = null;
    panel.append(el('p', { class: 'muted' }, 'Select an idea and click “Choose as final solution”. You can then refine it here while the map stays available.'));
    return;
  }
  if (!finalDraft || finalDraft.version !== fs.version || finalDraft.sourceId !== fs.sourceId) {
    finalDraft = { version: fs.version, sourceId: fs.sourceId, title: fs.title, description: fs.description };
  }
  const src = getIdea(state.session.ideaMap, fs.sourceId);
  const title = el('input', { value: finalDraft.title, oninput: (e) => (finalDraft.title = e.target.value) });
  const desc = el('textarea', { rows: 7, oninput: (e) => (finalDraft.description = e.target.value) });
  desc.value = finalDraft.description;
  add(panel,
    el('p', { class: 'muted' }, `Version ${fs.version}, based on `,
      src ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); select(src.id); } }, `“${src.title}”`) : 'a removed idea'),
    fs.sketch && el('img', { class: 'idea-sketch', src: fs.sketch, alt: 'Sketch of the source idea' }),
    el('label', {}, 'Title', title),
    el('label', {}, 'Description', desc),
    el('div', { class: 'row' },
      el('button', {
        class: 'primary',
        onclick: async () => {
          const data = await run('Saving final solution', () => api('PUT', '/api/final', { title: finalDraft.title, description: finalDraft.description }));
          if (data) toast(`Saved version ${data.session.finalSolution.version}`);
        },
      }, 'Save new version'),
      el('button', { class: 'ghost', onclick: () => { finalDraft = null; renderFinal(); } }, 'Discard edits'),
    ),
  );
  if (fs.history.length > 1) {
    panel.append(el('div', { class: 'muted' }, 'Earlier versions'),
      el('ol', { class: 'history' }, ...fs.history.map((v, i) => el('li', {},
        `${v.title} `, el('span', { class: 'muted' }, new Date(v.savedAt).toLocaleTimeString()),
        i + 1 !== fs.version && el('button', {
          onclick: () => { finalDraft.title = v.title; finalDraft.description = v.description; renderFinal(); },
          title: 'Load this version into the editor',
        }, 'load'),
      )).reverse()));
  }
}

// ---------------------------------------------------------------------------- utilities
function toast(msg, kind = 'info', retry = null) {
  const t = el('div', { class: `toast ${kind}` }, msg);
  if (retry) {
    t.append(' ', el('button', { class: 'small', onclick: () => { t.remove(); retry(); } }, 'Retry'));
  }
  $('#toasts').append(t);
  setTimeout(() => t.remove(), retry ? 15000 : 6000);
}

function setupSketch(canvas) {
  const ctx = canvas.getContext('2d');
  let drawing = false, empty = true;
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)];
  };
  const clear = () => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    empty = true;
  };
  canvas.addEventListener('pointerdown', (e) => {
    drawing = true; empty = false;
    canvas.setPointerCapture(e.pointerId);
    ctx.beginPath(); ctx.moveTo(...point(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#1f2430';
    ctx.lineTo(...point(e)); ctx.stroke();
  });
  canvas.addEventListener('pointerup', () => (drawing = false));
  clear();
  return { clear, isEmpty: () => empty, toDataURL: () => canvas.toDataURL('image/png') };
}

window.addEventListener('resize', () => render());

// ---------------------------------------------------------------------------- boot
api('GET', '/api/session').then((d) => {
  state.session = d.session;
  $('#design-task').value = d.session.designTask || '';
  render();
}).catch((e) => toast(`Could not load session: ${e.message}`, 'error'));
