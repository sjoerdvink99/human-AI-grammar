// A notebook cell: chart_spec code -> chart output with a sketch overlay and a documentation panel.
// tool_4 (the notebook plugin interface) lives here: it composes cards and hosts every human step.
import { renderChart, el } from './chart.js';
import { classifySketch, selectData, isClick, distToPolyline } from '/shared/sketch.js';
import {
  selectFactTypes, extractFacts, isAmbiguousComparison,
  expandComparisons, extractComparisonFacts,
} from '/shared/facts.js';
import { factsToText, comparisonsToText } from '/shared/templates.js';

const SKETCH_COLORS = ['#d6336c', '#7048e8', '#1098ad', '#e8590c', '#2b8a3e', '#c2255c', '#5c7cfa', '#f08c00'];
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 9)}`;
const h = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
};

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}

// ---------- documentation_hierarchy helpers ----------
function findParent(node, id) {
  for (const c of node.children || []) {
    if ((c.cardId || c.id) === id) return node;
    if (c.type === 'group') {
      const p = findParent(c, id);
      if (p) return p;
    }
  }
  return null;
}
const nodeId = (n) => n.cardId || n.id;
function detach(root, id) {
  const p = findParent(root, id);
  if (!p) return null;
  const i = p.children.findIndex((c) => nodeId(c) === id);
  return p.children.splice(i, 1)[0];
}
function contains(node, id) {
  if (nodeId(node) === id) return true;
  return (node.children || []).some((c) => contains(c, id));
}
function cardsInOrder(node, out = []) {
  for (const c of node.children) c.type === 'card' ? out.push(c.cardId) : cardsInOrder(c, out);
  return out;
}

export class Cell {
  constructor(notebook, saved, index) {
    this.nb = notebook;
    this.index = index;
    this.id = saved.id || uid('cell');
    this.code = saved.code;
    this.ran = !!saved.ran;
    this.sketches = saved.sketches || [];
    this.cards = saved.cards || {};
    this.hierarchy = saved.hierarchy || { type: 'group', id: 'root', title: '', children: [] };
    this.counter = saved.counter || 0;
    this.groupCounter = saved.groupCounter || 0;
    this.selected = new Set();
    this.editing = null;
    this.dragId = null;
    for (const c of Object.values(this.cards)) if (c.status === 'loading') c.status = 'ready';
    this.root = h('section', { class: 'cell' });
    this.build();
    if (this.ran) this.run(true);
  }

  toJSON() {
    const { id, code, ran, sketches, cards, hierarchy, counter, groupCounter } = this;
    return { id, code, ran, sketches, cards, hierarchy, counter, groupCounter };
  }
  save() { this.nb.save(); }

  // ---------- layout ----------
  build() {
    this.codeArea = h('textarea', { class: 'code', spellcheck: 'false', onkeydown: (e) => {
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); this.run(); }
    } });
    this.codeArea.value = this.code;
    this.promptIn = h('div', { class: 'prompt' }, `In [${this.ran ? this.index + 1 : ' '}]:`);
    this.outArea = h('div', { class: 'output' });
    this.root.append(
      h('div', { class: 'input-row' },
        this.promptIn,
        h('div', { class: 'input-col' },
          h('div', { class: 'code-head' },
            h('span', { class: 'muted' }, 'chart_spec (JSON) — Shift+Enter to run'),
            h('span', { class: 'spacer' }),
            h('button', { class: 'btn', onclick: () => this.run() }, '▶ Run'),
            h('button', { class: 'btn ghost', title: 'Remove cell', onclick: () => this.nb.removeCell(this) }, '✕')),
          this.codeArea)),
      h('div', { class: 'output-row' }, h('div', { class: 'prompt out' }, ''), this.outArea),
    );
  }

  run(restoring = false) {
    let spec;
    try {
      spec = JSON.parse(this.codeArea.value);
      this.chart = renderChart(spec);
    } catch (e) {
      this.outArea.replaceChildren(h('pre', { class: 'error' }, String(e.message || e)));
      return;
    }
    if (!restoring && this.ran && this.codeArea.value !== this.code && this.sketches.length) {
      if (!confirm('Re-running with a changed chart removes its sketches and documentation cards. Continue?')) return;
      this.sketches = [];
      this.cards = {};
      this.hierarchy.children = [];
    }
    this.code = this.codeArea.value;
    this.spec = spec;
    this.ran = true;
    this.promptIn.textContent = `In [${this.index + 1}]:`;
    this.root.querySelector('.prompt.out').textContent = `Out[${this.index + 1}]:`;

    this.status = h('div', { class: 'status muted' }, 'Draw on the chart: circle items (closed path) or stroke across/along them (open path). Click a sketch to select its card.');
    this.panel = h('div', { class: 'doc-panel' });
    const chartBox = h('div', { class: 'chart-box' });
    chartBox.append(this.chart.svg);
    this.outArea.replaceChildren(
      h('div', { class: 'out-grid' },
        h('div', { class: 'chart-col' }, chartBox, this.status),
        this.panel));
    this.attachSketching();
    this.renderSketches();
    this.renderPanel();
    this.save();
  }

  // ---------- [human select] sketch_1 on chart_1 ----------
  attachSketching() {
    const svg = this.chart.svg;
    let pts = null;
    let live = null;
    const toLocal = (e) => {
      const r = svg.getBoundingClientRect();
      return [((e.clientX - r.left) * this.chart.width) / r.width, ((e.clientY - r.top) * this.chart.height) / r.height];
    };
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      svg.setPointerCapture(e.pointerId);
      pts = [toLocal(e)];
      live = el('path', { class: 'sketch live', stroke: this.nextColor() }, this.chart.sketchLayer);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!pts) return;
      pts.push(toLocal(e));
      live.setAttribute('d', 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L'));
    });
    const end = (e) => {
      if (!pts) return;
      const points = pts;
      pts = null;
      live.remove();
      if (isClick(points)) this.clickChart(points[0], e);
      else this.onSketch(points);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', () => { pts = null; live?.remove(); });
  }

  nextColor() { return SKETCH_COLORS[this.counter % SKETCH_COLORS.length]; }

  clickChart(p, e) {
    // Process 6 [human select]: clicking a sketch selects its documentation card(s).
    const hit = [...this.sketches].reverse().find((s) => distToPolyline(p, s.points) < 9);
    if (!(e.shiftKey || e.metaKey || e.ctrlKey)) this.selected.clear();
    if (hit) for (const c of Object.values(this.cards)) if (c.sketchId === hit.id && c.kind === 'finding') this.selected.add(c.id);
    this.renderPanel();
    this.renderSketches();
  }

  // ---------- Process 1: Generate Finding Documentation ----------
  async onSketch(points) {
    const spec = this.spec;
    const sketch_type = classifySketch(points); // [tool_1 assign]
    const data_subset = selectData(spec, this.chart.marks, points, sketch_type); // [tool_1 select]
    if (!data_subset.length) return this.setStatus(`${sketch_type} sketch selected no data — try again closer to the marks.`, true);
    const fact_types = selectFactTypes(spec, data_subset, sketch_type); // [tool_2 select]
    const data_facts = extractFacts(spec, data_subset, fact_types); // [tool_2 extract]
    const draft_texts = factsToText(data_facts); // [tool_3 translate]
    if (!draft_texts.length) return this.setStatus('No notable data facts for this selection.', true);

    const sketch = {
      id: uid('s'), n: ++this.counter, points, color: SKETCH_COLORS[(this.counter - 1) % SKETCH_COLORS.length],
      type: sketch_type, subset: data_subset.map((r) => r._i),
    };
    this.sketches.push(sketch); // sketches_1*
    this.setStatus(
      `Sketch ${sketch.n}: ${sketch_type} path → ${data_subset.length} item${data_subset.length > 1 ? 's' : ''} → facts: ${data_facts.map((f) => f.type).join(', ')} → polishing…`,
    );
    const card = this.composeCard(sketch, { kind: 'finding', drafts: draft_texts, facts: data_facts, highlight: sketch.subset });
    this.renderSketches();
    this.renderPanel();
    this.save();

    const ambiguous = isAmbiguousComparison(spec, data_subset);
    await Promise.all([
      this.polishFinding(card),
      ambiguous ? this.resolveAmbiguousComparisons(sketch, data_subset, card) : null,
    ]);
    this.setStatus(`Sketch ${sketch.n}: documented${ambiguous ? ' (+ alternative comparisons — delete the ones you did not mean)' : ''}.`);
  }

  /** [model modify]~ draft_texts_1* -> documentation_1 */
  async polishFinding(card) {
    card.status = 'loading';
    this.renderCard(card.id);
    try {
      const res = await post('/api/documentation', { draft_texts: card.drafts });
      if (!this.cards[card.id]) return; // deleted meanwhile
      card.text = res.documentation;
      card.source = res.source;
    } catch (e) {
      card.source = 'template';
      card.warning = e.message;
    }
    card.generated = card.text;
    card.status = 'ready';
    this.renderCard(card.id);
    this.save();
  }

  /** [tool_4 compose] documentation_1 + sketches_1* -> documentation_cards_1* */
  composeCard(sketch, { kind, drafts, facts, highlight, comparisonKind }, parent = this.hierarchy, index = parent.children.length) {
    const card = {
      id: uid('c'), sketchId: sketch.id, kind, comparisonKind,
      text: drafts.join(' '), generated: null, history: [], drafts, facts, highlight,
      status: 'loading', source: null,
    };
    this.cards[card.id] = card;
    parent.children.splice(index, 0, { type: 'card', cardId: card.id });
    return card;
  }

  // ---------- Process 2: Resolve Ambiguous Comparisons ----------
  async resolveAmbiguousComparisons(sketch, data_subset, findingCard) {
    const spec = this.spec;
    const comparison_options = expandComparisons(spec, data_subset); // [tool_2 expand]
    const comparison_facts = extractComparisonFacts(spec, comparison_options); // [tool_2 extract]
    const comparison_drafts = comparisonsToText(comparison_facts); // [tool_3 translate]

    // [tool_4 compose] -> comparison_cards_1*, grouped right after the finding card
    const parent = findParent(this.hierarchy, findingCard.id) || this.hierarchy;
    const at = parent.children.findIndex((c) => c.cardId === findingCard.id) + 1;
    const group = { type: 'group', id: uid('g'), kind: 'comparison', title: '', children: [] };
    parent.children.splice(at, 0, group);
    const cmpCards = comparison_facts.map((cf, k) =>
      this.composeCard(sketch, {
        kind: 'comparison', comparisonKind: cf.kind, drafts: [comparison_drafts[k]], facts: [cf], highlight: cf.memberIndices,
      }, group));
    this.retitleComparisonGroups();
    this.renderPanel();

    // [model modify]~ comparison_drafts_1* -> comparison_texts_1*
    let texts = comparison_drafts;
    let source = 'template';
    try {
      const res = await post('/api/comparisons', { comparison_drafts });
      texts = res.comparison_texts;
      source = res.source;
    } catch { /* keep template text */ }
    cmpCards.forEach((c, k) => {
      if (!this.cards[c.id]) return;
      c.text = texts[k];
      c.generated = texts[k];
      c.source = source;
      c.status = 'ready';
    });
    this.renderPanel();
    this.save();
  }

  retitleComparisonGroups(node = this.hierarchy) {
    for (const c of node.children) {
      if (c.type !== 'group') continue;
      if (c.kind === 'comparison') {
        c.title = c.children.length > 1
          ? `Ambiguous comparison — ${c.children.length} readings. Delete the ones you did not mean.`
          : 'Comparison';
      }
      this.retitleComparisonGroups(c);
    }
  }

  async regenerate(card) {
    if (card.kind === 'finding') return this.polishFinding(card);
    card.status = 'loading';
    this.renderCard(card.id);
    try {
      const res = await post('/api/comparisons', { comparison_drafts: card.drafts });
      if (!this.cards[card.id]) return;
      card.text = res.comparison_texts[0];
      card.source = res.source;
    } catch { /* keep */ }
    card.generated = card.text;
    card.status = 'ready';
    this.renderCard(card.id);
    this.save();
  }

  // ---------- Process 3: Edit Finding Documentation ----------
  commitEdit(card, text) {
    if (this.editing !== card.id) return;
    this.editing = null;
    this.editBuffer = null;
    text = text.trim();
    if (text && text !== card.text) {
      card.history.push(card.text); // documentation_1 kept; documentation_2 becomes current
      card.text = text;
    }
    this.renderCard(card.id);
    this.save();
  }
  revert(card) {
    card.history.push(card.text);
    card.text = card.generated;
    this.renderCard(card.id);
    this.save();
  }

  // ---------- Process 4: Group Related Findings ----------
  groupSelected() {
    const ids = [...this.selected].filter((id) => findParent(this.hierarchy, id));
    // drop items whose ancestor is also selected
    const top = ids.filter((id) => !ids.some((o) => o !== id && this.nodeById(o)?.type === 'group' && contains(this.nodeById(o), id)));
    if (top.length < 1) return;
    const order = this.flatOrder();
    top.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const firstParent = findParent(this.hierarchy, top[0]);
    const at = firstParent.children.findIndex((c) => nodeId(c) === top[0]);
    const group = { type: 'group', id: uid('g'), kind: 'user', title: `Group ${++this.groupCounter}`, children: [] };
    firstParent.children.splice(at, 0, group);
    for (const id of top) group.children.push(detach(this.hierarchy, id));
    this.prune();
    this.selected.clear();
    this.renderPanel();
    this.save();
  }

  nodeById(id, node = this.hierarchy) {
    for (const c of node.children) {
      if (nodeId(c) === id) return c;
      if (c.type === 'group') {
        const r = this.nodeById(id, c);
        if (r) return r;
      }
    }
    return null;
  }
  flatOrder(node = this.hierarchy, out = []) {
    for (const c of node.children) {
      out.push(nodeId(c));
      if (c.type === 'group') this.flatOrder(c, out);
    }
    return out;
  }

  // ---------- Process 5: Reorder Finding Documentation ----------
  moveNode(id, targetId, where) {
    if (id === targetId) return;
    const moving = this.nodeById(id);
    if (!moving) return;
    const target = targetId === 'root' ? this.hierarchy : this.nodeById(targetId);
    if (!target || (moving.type === 'group' && contains(moving, targetId))) return;
    detach(this.hierarchy, id);
    if (where === 'into') target.children.push(moving);
    else {
      const p = findParent(this.hierarchy, targetId);
      const i = p.children.findIndex((c) => nodeId(c) === targetId);
      p.children.splice(where === 'before' ? i : i + 1, 0, moving);
    }
    this.prune();
    this.renderPanel();
    this.save();
  }

  // ---------- Process 6 (and process 2's deletion of unwanted comparisons) ----------
  deleteCards(ids) {
    for (const id of ids) {
      const card = this.cards[id];
      if (!card) continue;
      if (card.kind === 'finding') {
        // remove the card together with its linked sketch (and that sketch's other cards)
        this.sketches = this.sketches.filter((s) => s.id !== card.sketchId);
        for (const c of Object.values(this.cards)) if (c.sketchId === card.sketchId) this.removeCard(c.id);
      } else {
        this.removeCard(id);
        if (!Object.values(this.cards).some((c) => c.sketchId === card.sketchId)) {
          this.sketches = this.sketches.filter((s) => s.id !== card.sketchId);
        }
      }
    }
    this.selected.clear();
    this.prune();
    this.renderSketches();
    this.renderPanel();
    this.save();
  }
  removeCard(id) {
    delete this.cards[id];
    detach(this.hierarchy, id);
  }
  prune(node = this.hierarchy) {
    node.children = node.children.filter((c) => {
      if (c.type !== 'group') return true;
      this.prune(c);
      return c.children.length > 0;
    });
    if (node === this.hierarchy) this.retitleComparisonGroups();
  }

  // ---------- rendering ----------
  setStatus(text, warn = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('warn', warn);
  }

  renderSketches(hover = null) {
    if (!this.chart) return;
    const layer = this.chart.sketchLayer;
    layer.replaceChildren();
    const selectedSketches = new Set([...this.selected].map((id) => this.cards[id]?.sketchId).filter(Boolean));
    for (const s of this.sketches) {
      const d = 'M' + s.points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L') + (s.type === 'closed' ? 'Z' : '');
      const cls = ['sketch', selectedSketches.has(s.id) ? 'selected' : '', hover && hover.sketchId === s.id ? 'hover' : ''].join(' ');
      el('path', { d, stroke: s.color, class: cls }, layer);
      const [x, y] = s.points[0];
      const badge = el('g', { class: 'sketch-badge', transform: `translate(${x},${y})` }, layer);
      el('circle', { r: 8, fill: s.color }, badge);
      el('text', { y: 3.5, 'text-anchor': 'middle' }, badge).textContent = s.n;
    }
    for (const [i, e] of this.chart.markEls) {
      e.classList.toggle('hl', !!hover && hover.highlight?.includes(i));
      e.classList.toggle('dim', !!hover && !hover.highlight?.includes(i));
    }
  }

  renderPanel() {
    if (!this.panel) return;
    const nSel = this.selected.size;
    const selCards = [...this.selected].filter((id) => this.cards[id]);
    const toolbar = h('div', { class: 'doc-toolbar' },
      h('strong', {}, 'Documentation'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', disabled: nSel < 1, title: 'Group the selected cards (Ctrl/⌘/Shift-click to select several)', onclick: () => this.groupSelected() }, `Group selected${nSel ? ` (${nSel})` : ''}`),
      h('button', { class: 'btn small danger', disabled: selCards.length < 1, title: 'Delete selected cards and their sketches (Delete key)', onclick: () => this.deleteCards(selCards) }, `Delete${selCards.length ? ` (${selCards.length})` : ''}`),
    );
    const tree = h('div', { class: 'doc-tree', 'data-node': 'root' });
    this.attachDrop(tree, 'root', true);
    if (!this.hierarchy.children.length) tree.append(h('p', { class: 'empty muted' }, 'Sketch on the chart to document a finding.'));
    for (const c of this.hierarchy.children) tree.append(this.renderNode(c));
    this.panel.replaceChildren(toolbar, tree);
    this.renderSketches();
  }

  renderNode(node) {
    if (node.type === 'card') return this.renderCardEl(this.cards[node.cardId]);
    const sel = this.selected.has(node.id);
    const body = h('div', { class: 'group-body' }, node.children.map((c) => this.renderNode(c)));
    const head = h('div', { class: 'group-head', draggable: 'true' },
      h('input', { type: 'checkbox', checked: sel, title: 'Select group', onclick: (e) => { e.stopPropagation(); this.toggleSelect(node.id, true); } }),
      node.kind === 'comparison'
        ? h('span', { class: 'group-title' }, node.title)
        : h('input', { class: 'group-title-input', value: node.title, onchange: (e) => { node.title = e.target.value; this.save(); }, onmousedown: (e) => e.stopPropagation() }),
    );
    const g = h('div', { class: `group ${node.kind || ''} ${sel ? 'selected' : ''}`, 'data-node': node.id }, head, body);
    this.attachDrag(head, node.id);
    this.attachDrop(head, node.id, true);
    this.attachDrop(body, node.id, true);
    return g;
  }

  renderCard(id) {
    const old = this.panel?.querySelector(`[data-node="${id}"]`);
    if (old && this.cards[id]) old.replaceWith(this.renderCardEl(this.cards[id]));
  }

  renderCardEl(card) {
    const sketch = this.sketches.find((s) => s.id === card.sketchId);
    const sel = this.selected.has(card.id);
    const label = card.kind === 'comparison'
      ? { same_group: `vs. same ${this.spec?.encoding?.color?.field || 'group'}`, same_x: `vs. same ${this.spec?.encoding?.x?.field || 'x'}`, all: 'vs. all items' }[card.comparisonKind]
      : `${sketch?.type || ''} path · ${card.highlight?.length || 0} item${card.highlight?.length === 1 ? '' : 's'}`;
    let textEl;
    if (this.editing === card.id) {
      textEl = h('textarea', { class: 'card-edit', rows: 4, onkeydown: (e) => {
        if (e.key === 'Escape') { this.editing = null; this.editBuffer = null; this.renderCard(card.id); }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.target.blur();
        e.stopPropagation();
      }, oninput: (e) => { this.editBuffer = e.target.value; },
      onblur: (e) => this.commitEdit(card, e.target.value), onmousedown: (e) => e.stopPropagation() });
      textEl.value = this.editBuffer ?? card.text;
      setTimeout(() => { textEl.focus(); textEl.style.height = textEl.scrollHeight + 'px'; });
    } else {
      textEl = h('div', { class: 'card-text', title: 'Click to edit', onclick: (e) => {
        if (card.status === 'loading' || e.shiftKey || e.metaKey || e.ctrlKey) return;
        e.stopPropagation();
        this.editing = card.id;
        this.editBuffer = null;
        this.renderCard(card.id);
      } }, card.text);
    }
    const edited = card.generated != null && card.text !== card.generated;
    const cardEl = h('div', {
      class: `card ${card.kind} ${sel ? 'selected' : ''} ${card.status === 'loading' ? 'loading' : ''}`,
      'data-node': card.id, draggable: this.editing === card.id ? 'false' : 'true', style: `--c:${sketch?.color || '#888'}`,
      onclick: (e) => this.toggleSelect(card.id, e.shiftKey || e.metaKey || e.ctrlKey),
      onmouseenter: () => this.renderSketches(card), onmouseleave: () => this.renderSketches(),
    },
      h('div', { class: 'card-head' },
        h('input', { type: 'checkbox', checked: sel, title: 'Select', onclick: (e) => { e.stopPropagation(); this.toggleSelect(card.id, true); } }),
        h('span', { class: 'badge' }, String(sketch?.n ?? '?')),
        h('span', { class: 'muted small' }, label),
        h('span', { class: 'spacer' }),
        card.status === 'loading' ? h('span', { class: 'spinner', title: 'Language model is polishing the template text' }) : null,
        card.source === 'template' && card.status !== 'loading' ? h('span', { class: 'tag', title: card.warning || 'Model unavailable or output rejected; showing template text' }, 'template') : null,
        h('button', { class: 'icon', title: 'Regenerate text', disabled: card.status === 'loading', onclick: (e) => { e.stopPropagation(); this.regenerate(card); } }, '↻'),
        h('button', { class: 'icon', title: card.kind === 'finding' ? 'Delete card and its sketch' : 'Delete this comparison', onclick: (e) => { e.stopPropagation(); this.deleteCards([card.id]); } }, '✕'),
      ),
      textEl,
      h('details', { class: 'card-facts', onclick: (e) => e.stopPropagation() },
        h('summary', {}, `data facts (${card.drafts.length})`),
        h('ul', {}, card.drafts.map((d) => h('li', {}, d)))),
      edited ? h('div', { class: 'card-foot' }, h('span', { class: 'muted small' }, 'edited'),
        h('button', { class: 'link', onclick: (e) => { e.stopPropagation(); this.revert(card); } }, 'revert to generated')) : null,
    );
    this.attachDrag(cardEl, card.id);
    this.attachDrop(cardEl, card.id, false);
    return cardEl;
  }

  toggleSelect(id, additive) {
    if (additive) this.selected.has(id) ? this.selected.delete(id) : this.selected.add(id);
    else if (this.selected.size === 1 && this.selected.has(id)) this.selected.clear();
    else { this.selected.clear(); this.selected.add(id); }
    this.renderPanel();
  }

  attachDrag(elm, id) {
    elm.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      this.dragId = id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      elm.closest('[data-node]')?.classList.add('dragging');
    });
    elm.addEventListener('dragend', () => {
      this.dragId = null;
      this.panel.querySelectorAll('.dragging,.drop-before,.drop-after,.drop-into').forEach((n) => n.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-into'));
    });
  }

  attachDrop(elm, targetId, into) {
    const clear = () => elm.classList.remove('drop-before', 'drop-after', 'drop-into');
    const where = (e) => {
      if (into) return 'into';
      const r = elm.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
    };
    elm.addEventListener('dragover', (e) => {
      if (!this.dragId || this.dragId === targetId) return;
      e.preventDefault();
      e.stopPropagation();
      clear();
      elm.classList.add(`drop-${where(e)}`);
    });
    elm.addEventListener('dragleave', clear);
    elm.addEventListener('drop', (e) => {
      if (!this.dragId) return;
      e.preventDefault();
      e.stopPropagation();
      clear();
      this.moveNode(this.dragId, targetId, where(e));
    });
  }

  onKey(e) {
    if (this.editing || !this.selected.size) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const ids = [...this.selected].filter((id) => this.cards[id]);
      if (ids.length) { this.deleteCards(ids); return true; }
    }
    if (e.key === 'Escape') { this.selected.clear(); this.renderPanel(); return true; }
    return false;
  }

  /** documentation cards in narrative (hierarchy) order — used by tests/debugging. */
  orderedCards() { return cardsInOrder(this.hierarchy).map((id) => this.cards[id]); }
}
