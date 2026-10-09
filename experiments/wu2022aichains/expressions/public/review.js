// Processes 1–4: peer review rewriting with an editable review chain.
import { $, el, api, withBusy, fmtTime } from './common.js';

const SAMPLE_FEEDBACK =
  "Your presentation was way too long and I got bored halfway. The slides had walls of text, nobody can read that. " +
  "You also never explained why the project matters. Also you talked too fast.";

const DEFAULT_IDEATION_PROMPT =
  'For each problem, brainstorm one creative, specific idea the author could try, phrased as an encouraging question.';

const state = {
  chainVersions: [],   // review_chain_1, review_chain_2, … (process 4 keeps all versions)
  chainIndex: 0,       // index of the chain version used by processes 1–3
  selectedNode: null,
  problems: null,      // problems_1
  suggestionsModel: [],// suggestions_1 as generated (to mark edits)
  suggestions: [],     // current suggestions (suggestions_2 after human modify)
  reviews: [],         // friendly_review_1, friendly_review_2, …
  promptedSuggestions: [], // prompted_suggestions_1
  reviewsFromPrompt: [],   // review_from_prompt_1, …
};

const chain = () => state.chainVersions[state.chainIndex];

// ---------- review_chain graph (process 4) ----------
function renderChain() {
  const svg = $('chain-svg');
  const c = chain();
  const w = 170, h = 56, gap = (640 - c.nodes.length * w) / (c.nodes.length + 1);
  const pos = {};
  c.nodes.forEach((n, i) => (pos[n.id] = { x: gap + i * (w + gap), y: 32 }));
  const done = {
    extract: !!state.problems,
    generate: state.suggestions.length > 0,
    compose: state.reviews.length > 0,
  };
  svg.innerHTML =
    '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
    '<path d="M0,0 L10,5 L0,10 z" fill="#b8bac0"/></marker></defs>';
  const ns = 'http://www.w3.org/2000/svg';
  for (const e of c.edges) {
    const a = pos[e.from], b = pos[e.to];
    const line = document.createElementNS(ns, 'line');
    Object.entries({ x1: a.x + w, y1: a.y + h / 2, x2: b.x - 2, y2: b.y + h / 2 }).forEach(([k, v]) => line.setAttribute(k, v));
    svg.append(line);
  }
  c.nodes.forEach((n, i) => {
    const g = document.createElementNS(ns, 'g');
    g.setAttribute('class', `node${state.selectedNode === n.id ? ' sel' : ''}${done[n.id] ? ' done' : ''}`);
    g.setAttribute('transform', `translate(${pos[n.id].x},${pos[n.id].y})`);
    g.innerHTML = `<rect width="${w}" height="${h}"></rect>` +
      `<text x="10" y="22"></text><text class="op" x="10" y="40"></text>`;
    g.querySelectorAll('text')[0].textContent = `${i + 1}. ${n.label}`;
    g.querySelectorAll('text')[1].textContent = `[${n.op}]${done[n.id] ? ' ✓' : ''}`;
    g.addEventListener('click', () => selectNode(n.id));
    svg.append(g);
  });
  $('chain-version').textContent = `review_chain_${state.chainIndex + 1}`;
  const sel = $('chain-versions');
  sel.innerHTML = '';
  state.chainVersions.forEach((_, i) =>
    sel.append(el('option', { value: i, ...(i === state.chainIndex ? { selected: '' } : {}) }, `review_chain_${i + 1}`)));
}

function selectNode(id) {
  state.selectedNode = id;
  const n = chain().nodes.find((x) => x.id === id);
  $('node-label').value = n.label;
  $('node-prompt').value = n.prompt;
  $('chain-editor').classList.remove('hidden');
  renderChain();
}

async function saveChainVersion() {
  const next = structuredClone(chain());
  const n = next.nodes.find((x) => x.id === state.selectedNode);
  n.label = $('node-label').value.trim() || n.label;
  n.prompt = $('node-prompt').value;
  await withBusy($('chain-save'), async () => {
    const { review_chain } = await api('review/chain/validate', { review_chain: next });
    state.chainVersions.push(review_chain);
    state.chainIndex = state.chainVersions.length - 1;
  });
  renderChain();
}

// ---------- process 1 ----------
function clearAfterFeedback() {
  state.problems = null;
  state.suggestions = [];
  state.suggestionsModel = [];
  state.promptedSuggestions = [];
  renderAll();
}

async function extract() {
  await withBusy($('btn-extract'), async () => {
    const { problems } = await api('review/extract', {
      review_chain: chain(),
      original_feedback: $('original-feedback').value,
    });
    clearAfterFeedback();
    state.problems = problems;
  });
  renderAll();
}

async function suggest() {
  await withBusy($('btn-suggest'), async () => {
    const { suggestions } = await api('review/suggest', { review_chain: chain(), problems: state.problems });
    state.suggestionsModel = suggestions;
    state.suggestions = structuredClone(suggestions);
  });
  renderAll();
}

async function compose(button, source) {
  const list = state.suggestions.filter((s) => s.text.trim());
  await withBusy(button, async () => {
    const { review } = await api('review/compose', {
      review_chain: chain(), problems: state.problems, suggestions: list,
    });
    state.reviews.push({ text: review, source, chainVersion: state.chainIndex + 1, time: fmtTime() });
  });
  renderAll();
}

async function runChain() {
  const btn = $('run-chain');
  btn.classList.add('busy');
  try {
    await extract();
    await suggest();
    await compose($('btn-compose'), 'chain');
  } catch { /* toast already shown */ } finally {
    btn.classList.remove('busy');
  }
}

// ---------- process 3 ----------
async function ideate() {
  await withBusy($('btn-ideate'), async () => {
    const { prompted_suggestions } = await api('review/ideate', {
      review_chain: chain(), problems: state.problems, ideation_prompt: $('ideation-prompt').value,
    });
    state.promptedSuggestions = prompted_suggestions;
  });
  renderAll();
}

async function composeFromPrompt() {
  await withBusy($('btn-compose-prompted'), async () => {
    const { review } = await api('review/compose', {
      review_chain: chain(), problems: state.problems, suggestions: state.promptedSuggestions,
    });
    state.reviewsFromPrompt.push({
      text: review, prompt: $('ideation-prompt').value, chainVersion: state.chainIndex + 1, time: fmtTime(),
    });
  });
  renderAll();
}

// ---------- rendering ----------
function renderSuggestionGroups(container, list, { editable }) {
  container.innerHTML = '';
  if (!state.problems || !list.length) return;
  state.problems.forEach((p, pi) => {
    const group = el('div', { class: 'sugg-group' }, el('div', { class: 'problem' }, `Problem ${pi + 1}: ${p}`));
    list.forEach((s, si) => {
      if (s.problem !== pi) return;
      if (!editable) { group.append(el('p', { class: 'out small' }, `→ ${s.text}`)); return; }
      const original = state.suggestionsModel[si]?.text;
      const ta = el('textarea', { rows: 2 });
      ta.value = s.text;
      const row = el('div', { class: `sugg${original !== s.text ? ' edited' : ''}` }, ta,
        el('button', { title: 'Remove suggestion', onclick: () => { state.suggestions.splice(si, 1); state.suggestionsModel.splice(si, 1); renderAll(); } }, '✕'));
      ta.addEventListener('input', () => { s.text = ta.value; row.classList.toggle('edited', original !== s.text); });
      group.append(row);
    });
    if (editable) {
      group.append(el('button', { class: 'small', onclick: () => {
        state.suggestions.push({ problem: pi, text: '' });
        state.suggestionsModel.push({ problem: pi, text: null });
        renderAll();
      } }, '+ add suggestion'));
    }
    container.append(group);
  });
}

function reviewCard(r, i, prefix, extra) {
  return el('div', { class: 'card' },
    el('div', { class: 'meta' }, el('span', {}, `${prefix}_${i + 1}${extra ? ` · ${extra}` : ''}`),
      el('span', {}, `chain v${r.chainVersion} · ${r.time}`)),
    el('p', {}, r.text));
}

function renderAll() {
  const has = (x) => Array.isArray(x) && x.length > 0;
  $('problems').innerHTML = '';
  (state.problems || []).forEach((p) => $('problems').append(el('li', {}, p)));
  renderSuggestionGroups($('suggestions'), state.suggestions, { editable: true });
  renderSuggestionGroups($('prompted-suggestions'), state.promptedSuggestions, { editable: false });

  $('reviews').innerHTML = '';
  state.reviews.slice().reverse().forEach((r, ri) => {
    const i = state.reviews.length - 1 - ri;
    $('reviews').append(reviewCard(r, i, 'friendly_review', r.source === 'edited' ? 'from edited suggestions' : ''));
  });
  $('reviews-from-prompt').innerHTML = '';
  state.reviewsFromPrompt.slice().reverse().forEach((r, ri) => {
    const i = state.reviewsFromPrompt.length - 1 - ri;
    $('reviews-from-prompt').append(reviewCard(r, i, 'review_from_prompt', `“${r.prompt.slice(0, 50)}…”`));
  });

  $('btn-suggest').disabled = !has(state.problems);
  $('btn-compose').disabled = !has(state.suggestions);
  $('btn-recompose').disabled = !has(state.suggestions);
  $('btn-ideate').disabled = !has(state.problems);
  $('btn-compose-prompted').disabled = !has(state.promptedSuggestions);
  renderChain();
}

export async function initReview() {
  $('original-feedback').value = SAMPLE_FEEDBACK;
  $('ideation-prompt').value = DEFAULT_IDEATION_PROMPT;
  const res = await fetch('/api/review/chain/default');
  state.chainVersions = [(await res.json()).review_chain];
  renderAll();

  $('btn-extract').addEventListener('click', () => extract().catch(() => {}));
  $('btn-suggest').addEventListener('click', () => suggest().catch(() => {}));
  $('btn-compose').addEventListener('click', () => compose($('btn-compose'), 'chain').catch(() => {}));
  $('btn-recompose').addEventListener('click', () => compose($('btn-recompose'), 'edited').catch(() => {}));
  $('run-chain').addEventListener('click', runChain);
  $('btn-ideate').addEventListener('click', () => ideate().catch(() => {}));
  $('btn-compose-prompted').addEventListener('click', () => composeFromPrompt().catch(() => {}));
  $('chain-save').addEventListener('click', () => saveChainVersion().catch(() => {}));
  $('chain-cancel').addEventListener('click', () => {
    state.selectedNode = null;
    $('chain-editor').classList.add('hidden');
    renderChain();
  });
  $('chain-revert').addEventListener('click', () => {
    state.chainIndex = Number($('chain-versions').value);
    if (state.selectedNode) selectNode(state.selectedNode);
    renderChain();
  });
}
