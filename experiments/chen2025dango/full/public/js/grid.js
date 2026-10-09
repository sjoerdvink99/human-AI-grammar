// Table grid: read-only view and the demonstration editor (process 1, [human modify]).
import { coerce } from './csv.js';

const MAX_RENDER_ROWS = 300;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cellHtml = (v) => (v === null || v === undefined ? '<td class="null">null</td>'
  : `<td class="${typeof v === 'number' ? 'num' : ''}" title="${esc(v)}">${esc(v)}</td>`);

/** Read-only table rendering. */
export function renderTable(el, table, { caption } = {}) {
  if (!table) { el.innerHTML = '<p class="empty">No table selected.</p>'; return; }
  const rows = table.rows.slice(0, MAX_RENDER_ROWS);
  el.innerHTML = `${caption ? `<div class="more-rows">${caption}</div>` : ''}
  <table class="grid"><thead><tr><th class="rowh">#</th>${table.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r, i) => `<tr><th class="rowh">${i + 1}</th>${r.map(cellHtml).join('')}</tr>`).join('')}</tbody></table>
  ${table.rows.length > rows.length || (table.total_rows ?? 0) > rows.length ? `<div class="more-rows">Showing ${rows.length} of ${table.total_rows ?? table.rows.length} rows</div>` : ''}`;
}

/**
 * Demonstration editor. Mutates `demo` (a demo_tables_1 entry) and reports every change
 * as an event through `log(event)`; never touches the original table.
 */
export class DemoGrid {
  constructor(el, log) {
    this.el = el;
    this.log = log;
    this.sel = null; // {row?, col?}
    this.demo = null;
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('dblclick', (e) => this.onDblClick(e));
    el.addEventListener('keydown', (e) => this.onKey(e));
    el.addEventListener('dragstart', (e) => this.onDragStart(e));
    el.addEventListener('dragover', (e) => this.onDragOver(e));
    el.addEventListener('dragleave', (e) => e.target.closest?.('.drop-target')?.classList.remove('drop-target'));
    el.addEventListener('drop', (e) => this.onDrop(e));
    el.tabIndex = 0;
  }

  show(demo) {
    this.active = true;
    if (demo !== this.demo) this.sel = null;
    this.demo = demo;
    this.render();
  }

  render() {
    const t = this.demo;
    if (!t) { this.el.innerHTML = '<p class="empty">No table.</p>'; return; }
    const meta = t._meta;
    const rows = t.rows.slice(0, MAX_RENDER_ROWS);
    const s = this.sel || {};
    const head = t.columns.map((c, j) => `<th draggable="true" data-col="${j}" class="${s.col === j && s.row == null ? 'colsel' : ''}" title="Drag to move · double-click to rename">${esc(c)}</th>`).join('');
    const body = rows.map((r, i) => {
      const rid = meta.rowIds[i];
      const ins = meta.inserted.includes(rid);
      const cells = r.map((v, j) => {
        const cls = [typeof v === 'number' ? 'num' : '', v == null ? 'null' : '',
          meta.edited.includes(`${rid}|${t.columns[j]}`) ? 'edited' : '',
          s.row === i && s.col === j ? 'sel' : '', s.row === i && s.col == null ? 'rowsel' : '', s.col === j && s.row == null ? 'colsel' : ''].filter(Boolean).join(' ');
        return `<td data-row="${i}" data-col="${j}" class="${cls}">${v == null ? 'null' : esc(v)}</td>`;
      }).join('');
      return `<tr class="${ins ? 'inserted' : ''}"><th class="rowh ${s.row === i && s.col == null ? 'rowsel' : ''}" draggable="true" data-row="${i}" title="Drag to move">${i + 1}</th>${cells}</tr>`;
    }).join('');
    this.el.innerHTML = `<table class="grid demo"><thead><tr><th class="rowh">#</th>${head}</tr></thead><tbody>${body}</tbody></table>
      ${t.rows.length > rows.length ? `<div class="more-rows">Showing ${rows.length} of ${t.rows.length} rows</div>` : ''}`;
  }

  // ---------------------------------------------------------------- selection & editing
  onClick(e) {
    if (!this.active) return;
    const td = e.target.closest('td[data-row]');
    const th = e.target.closest('th[data-col]');
    const rh = e.target.closest('th.rowh[data-row]');
    if (e.target.tagName === 'INPUT') return;
    if (td) this.sel = { row: +td.dataset.row, col: +td.dataset.col };
    else if (th) this.sel = { col: +th.dataset.col };
    else if (rh) this.sel = { row: +rh.dataset.row };
    else return;
    this.render();
    this.el.focus();
  }

  onDblClick(e) {
    if (!this.active) return;
    const td = e.target.closest('td[data-row]');
    const th = e.target.closest('th[data-col]');
    if (td) this.editCell(+td.dataset.row, +td.dataset.col);
    else if (th) this.renameColumn(+th.dataset.col);
  }

  onKey(e) {
    if (!this.active) return;
    if (e.target.tagName === 'INPUT' || !this.sel) return;
    const { row, col } = this.sel;
    if (row != null && col != null) {
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.editCell(row, col); }
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); this.editCell(row, col, e.key); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); this.setCell(row, col, null); }
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        this.sel = { row: clamp(row + d[0], 0, this.demo.rows.length - 1), col: clamp(col + d[1], 0, this.demo.columns.length - 1) };
        this.render();
      }
    }
  }

  editCell(i, j, initial) {
    const td = this.el.querySelector(`td[data-row="${i}"][data-col="${j}"]`);
    if (!td) return;
    const old = this.demo.rows[i][j];
    td.innerHTML = '';
    const input = document.createElement('input');
    input.value = initial ?? (old == null ? '' : String(old));
    td.appendChild(input);
    input.focus();
    if (initial == null) input.select();
    let done = false;
    const commit = (save) => {
      if (done) return; done = true;
      if (save) this.setCell(i, j, coerce(input.value));
      else this.render();
      this.el.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      if (e.key === 'Escape') { e.preventDefault(); commit(false); }
      if (e.key === 'Tab') { e.preventDefault(); commit(true); this.sel = { row: i, col: clamp(j + 1, 0, this.demo.columns.length - 1) }; this.render(); }
    });
    input.addEventListener('blur', () => commit(true));
  }

  setCell(i, j, value) {
    const t = this.demo, old = t.rows[i][j];
    if ((old ?? null) === (value ?? null)) { this.render(); return; }
    const row_context = Object.fromEntries(t.columns.map((c, k) => [c, t.rows[i][k] ?? null]));
    t.rows[i][j] = value;
    const key = `${t._meta.rowIds[i]}|${t.columns[j]}`;
    if (!t._meta.edited.includes(key)) t._meta.edited.push(key);
    this.log({ kind: 'cell_edit', table: t.name, row: i, column: t.columns[j], old_value: old ?? null, new_value: value ?? null, row_context });
    this.render();
  }

  renameColumn(j) {
    const t = this.demo, old = t.columns[j];
    const name = prompt(`Rename column "${old}" to:`, old);
    if (!name || name === old) return;
    if (t.columns.includes(name)) { alert(`Column "${name}" already exists.`); return; }
    t.columns[j] = name;
    t._meta.edited = t._meta.edited.map((k) => (k.endsWith(`|${old}`) ? k.replace(`|${old}`, `|${name}`) : k));
    this.log({ kind: 'column_rename', table: t.name, old_name: old, new_name: name });
    this.render();
  }

  // ---------------------------------------------------------------- toolbar actions
  act(action) {
    const t = this.demo;
    if (!t) return;
    const s = this.sel || {};
    const need = (what) => { alert(`Select a ${what} first.`); };
    switch (action) {
      case 'row-above': case 'row-below': {
        const at = s.row == null ? (action === 'row-above' ? 0 : t.rows.length) : s.row + (action === 'row-below' ? 1 : 0);
        t.rows.splice(at, 0, t.columns.map(() => null));
        const rid = t._meta.nextId++;
        t._meta.rowIds.splice(at, 0, rid);
        t._meta.inserted.push(rid);
        this.sel = { row: at, col: 0 };
        this.log({ kind: 'row_insert', table: t.name, position: at, values: Object.fromEntries(t.columns.map((c) => [c, null])) });
        break;
      }
      case 'row-delete': {
        if (s.row == null) return need('row');
        const [removed] = t.rows.splice(s.row, 1);
        t._meta.rowIds.splice(s.row, 1);
        this.log({ kind: 'row_delete', table: t.name, position: s.row, values: Object.fromEntries(t.columns.map((c, k) => [c, removed[k]])) });
        this.sel = null;
        break;
      }
      case 'col-left': case 'col-right': {
        const name = prompt('Name of the new column:');
        if (!name) return;
        if (t.columns.includes(name)) { alert(`Column "${name}" already exists.`); return; }
        const at = s.col == null ? (action === 'col-left' ? 0 : t.columns.length) : s.col + (action === 'col-right' ? 1 : 0);
        t.columns.splice(at, 0, name);
        t.rows.forEach((r) => r.splice(at, 0, null));
        this.sel = { col: at };
        this.log({ kind: 'column_insert', table: t.name, column: name, position: at });
        break;
      }
      case 'col-delete': {
        if (s.col == null) return need('column');
        const name = t.columns[s.col];
        t.columns.splice(s.col, 1);
        t.rows.forEach((r) => r.splice(s.col, 1));
        this.log({ kind: 'column_delete', table: t.name, column: name, position: s.col });
        this.sel = null;
        break;
      }
      case 'sort-asc': case 'sort-desc': {
        if (s.col == null) return need('column');
        const j = s.col, dir = action === 'sort-desc' ? -1 : 1;
        const order = t.rows.map((r, i) => i).sort((a, b) => dir * cmp(t.rows[a][j], t.rows[b][j]));
        t.rows = order.map((i) => t.rows[i]);
        t._meta.rowIds = order.map((i) => t._meta.rowIds[i]);
        this.log({ kind: 'sort', table: t.name, column: t.columns[j], descending: dir < 0 });
        break;
      }
      default: return;
    }
    this.render();
  }

  // ---------------------------------------------------------------- drag to move rows / columns
  onDragStart(e) {
    if (!this.active) return;
    const th = e.target.closest('th[draggable]');
    if (!th) return;
    const payload = th.dataset.col != null ? `col:${th.dataset.col}` : `row:${th.dataset.row}`;
    e.dataTransfer.setData('text/plain', payload);
    e.dataTransfer.effectAllowed = 'move';
  }

  onDragOver(e) {
    const target = e.target.closest('th[data-col], th.rowh[data-row], td');
    if (!target) return;
    e.preventDefault();
    const mark = target.dataset.col != null && target.tagName === 'TH' ? target : target.closest('tr');
    this.el.querySelectorAll('.drop-target').forEach((n) => n !== mark && n.classList.remove('drop-target'));
    mark.classList.add('drop-target');
  }

  onDrop(e) {
    e.preventDefault();
    this.el.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
    const [kind, idx] = (e.dataTransfer.getData('text/plain') || '').split(':');
    const from = Number(idx);
    const t = this.demo;
    if (kind === 'col') {
      const th = e.target.closest('th[data-col]');
      if (!th) return;
      const to = Number(th.dataset.col);
      if (to === from) return;
      const name = t.columns[from];
      move(t.columns, from, to);
      t.rows.forEach((r) => move(r, from, to));
      this.sel = { col: to };
      this.log({ kind: 'column_move', table: t.name, column: name, from, to });
    } else if (kind === 'row') {
      const cell = e.target.closest('[data-row]');
      if (!cell) return;
      const to = Number(cell.dataset.row);
      if (to === from) return;
      const values = Object.fromEntries(t.columns.map((c, k) => [c, t.rows[from][k]]));
      move(t.rows, from, to);
      move(t._meta.rowIds, from, to);
      this.sel = { row: to };
      this.log({ kind: 'row_move', table: t.name, from, to, values });
    } else return;
    this.render();
  }
}

/** Create a demo_tables_1 entry from an original table. */
export function makeDemoTable(table) {
  return { name: table.name, columns: [...table.columns], rows: table.rows.map((r) => [...r]),
    _meta: { rowIds: table.rows.map((_, i) => i), nextId: table.rows.length, edited: [], inserted: [] } };
}

function move(arr, from, to) { const [x] = arr.splice(from, 1); arr.splice(to, 0, x); }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function cmp(a, b) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}
