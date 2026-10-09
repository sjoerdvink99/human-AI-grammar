// Notebook shell (stand-in for the Jupyter Notebook host of the plugin).
import { Cell } from './cell.js';
import { PRESETS, specToCode } from './presets.js';

const STORE = 'systemx-notebook-v1';

class Notebook {
  constructor(root) {
    this.root = root;
    this.cells = [];
    this.loading = true;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* ignore */ }
    const initial = saved?.cells?.length
      ? saved.cells
      : Object.values(PRESETS).slice(0, 3).map((spec) => ({ code: specToCode(spec), ran: true }));
    initial.forEach((c) => this.addCell(c, false));
    this.loading = false;
    this.save();
    document.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t.closest && t.closest('textarea, input')) return;
      for (const c of this.cells) if (c.onKey(e)) { e.preventDefault(); break; }
    });
  }

  addCell(saved, persist = true) {
    const cell = new Cell(this, saved, this.cells.length);
    this.cells.push(cell);
    this.root.append(cell.root);
    if (persist) this.save();
    return cell;
  }

  removeCell(cell) {
    if (!confirm('Remove this cell and its documentation?')) return;
    cell.root.remove();
    this.cells = this.cells.filter((c) => c !== cell);
    this.save();
  }

  save() {
    if (this.loading) return;
    localStorage.setItem(STORE, JSON.stringify({ cells: this.cells.map((c) => c.toJSON()) }));
  }

  reset() {
    if (!confirm('Reset the notebook to the example cells? All sketches and documentation are lost.')) return;
    localStorage.removeItem(STORE);
    location.reload();
  }
}

const nb = new Notebook(document.getElementById('cells'));

const presetSel = document.getElementById('preset');
for (const name of Object.keys(PRESETS)) presetSel.append(new Option(name, name));
document.getElementById('add-cell').addEventListener('click', () => {
  const cell = nb.addCell({ code: specToCode(PRESETS[presetSel.value]), ran: false });
  cell.run();
  cell.root.scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('reset').addEventListener('click', () => nb.reset());

fetch('/api/info').then((r) => r.json()).then((i) => {
  document.getElementById('kernel').textContent = `model: ${i.provider}`;
}).catch(() => {});

window.notebook = nb;
