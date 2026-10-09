// P3.6 [human compose]: illustration_materials_1 → illustration_1
// A minimal layer composer: move, resize, reorder, delete, add a caption, export SVG / PNG.
const NS = 'http://www.w3.org/2000/svg';
const W = 960;
const H = 540;

export class Composer {
  constructor(root, { svgDataUrl, download, getCaption }) {
    this.root = root;
    this.svgDataUrl = svgDataUrl;
    this.download = download;
    this.getCaption = getCaption;
    this.layers = [];
    this.selected = null;
    this.bg = '#ffffff';
    this.nextId = 1;
    this.build();
    this.render();
  }

  build() {
    this.root.className = 'composer';
    this.root.innerHTML = `
      <div class="toolbar">
        <button type="button" data-act="caption" class="small">Add caption</button>
        <button type="button" data-act="forward" class="ghost small">Bring forward</button>
        <button type="button" data-act="backward" class="ghost small">Send backward</button>
        <button type="button" data-act="flip" class="ghost small">Flip</button>
        <button type="button" data-act="delete" class="ghost small">Delete</button>
        <label class="small">Canvas <input type="color" data-act="bg" value="#ffffff"></label>
        <span class="text-tools hidden"><input type="text" data-act="text" size="40"> size <input type="number" data-act="size" min="10" max="120" value="32"> <input type="color" data-act="color" value="#222222"></span>
        <span class="spacer"></span>
        <button type="button" data-act="svg" class="small">Export SVG</button>
        <button type="button" data-act="png" class="small">Export PNG</button>
      </div>`;
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.setAttribute('class', 'stage');
    this.root.append(this.svg);
    const q = (a) => this.root.querySelector(`[data-act="${a}"]`);
    q('caption').onclick = () => this.addText(this.getCaption() || 'Your analogy here');
    q('forward').onclick = () => this.move(1);
    q('backward').onclick = () => this.move(-1);
    q('flip').onclick = () => { const l = this.sel(); if (l?.type === 'image') { l.flip = !l.flip; this.render(); } };
    q('delete').onclick = () => { this.layers = this.layers.filter((l) => l.id !== this.selected); this.selected = null; this.render(); };
    q('bg').oninput = (e) => { this.bg = e.target.value; this.render(); };
    q('text').oninput = (e) => { const l = this.sel(); if (l?.type === 'text') { l.text = e.target.value; this.render(); } };
    q('size').oninput = (e) => { const l = this.sel(); if (l?.type === 'text') { l.size = Number(e.target.value) || 32; this.render(); } };
    q('color').oninput = (e) => { const l = this.sel(); if (l?.type === 'text') { l.color = e.target.value; this.render(); } };
    q('svg').onclick = () => this.download('illustration.svg', new Blob([this.serialize()], { type: 'image/svg+xml' }));
    q('png').onclick = () => this.exportPng();
    this.svg.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', () => { this.drag = null; });
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && document.activeElement === document.body) q('delete').click();
    });
  }

  sel() { return this.layers.find((l) => l.id === this.selected); }

  addImage(material) {
    const isBg = material.kind === 'background';
    // A referenced SVG applies its own preserveAspectRatio, so backgrounds get "slice" on their root to cover the canvas.
    const bgSvg = () => material.svg.replace(/<svg\b([^>]*)>/i, (m, attrs) => `<svg${attrs.replace(/\spreserveAspectRatio="[^"]*"/i, '')} preserveAspectRatio="xMidYMid slice">`);
    const layer = isBg
      ? { id: this.nextId++, type: 'image', href: this.svgDataUrl(bgSvg()), x: 0, y: 0, w: W, h: H, slice: true, name: material.keyword }
      : { id: this.nextId++, type: 'image', href: this.svgDataUrl(material.svg), x: W / 2 - 120 + (this.layers.length % 5) * 20, y: H / 2 - 120, w: 240, h: 240, name: material.keyword };
    if (isBg) this.layers.unshift(layer); else this.layers.push(layer);
    this.selected = layer.id;
    this.render();
  }

  addText(text) {
    const layer = { id: this.nextId++, type: 'text', text, x: 40, y: H - 50, size: 30, color: '#222222' };
    this.layers.push(layer);
    this.selected = layer.id;
    this.render();
  }

  move(dir) {
    const i = this.layers.findIndex((l) => l.id === this.selected);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.layers.length) return;
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this.render();
  }

  point(e) {
    const p = this.svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(this.svg.getScreenCTM().inverse());
  }

  onDown(e) {
    const handle = e.target.closest('[data-handle]');
    const node = e.target.closest('[data-id]');
    const p = this.point(e);
    if (handle) {
      const l = this.sel();
      this.drag = { mode: 'resize', l, start: p, w: l.w, h: l.h, size: l.size };
    } else if (node) {
      this.selected = Number(node.dataset.id);
      const l = this.sel();
      this.drag = { mode: 'move', l, dx: p.x - l.x, dy: p.y - l.y };
      this.render();
    } else {
      this.selected = null;
      this.render();
    }
    e.preventDefault();
  }

  onMove(e) {
    if (!this.drag) return;
    const p = this.point(e);
    const { l } = this.drag;
    if (this.drag.mode === 'move') {
      l.x = p.x - this.drag.dx; l.y = p.y - this.drag.dy;
    } else if (l.type === 'image') {
      const scale = Math.max(0.1, (this.drag.w + (p.x - this.drag.start.x)) / this.drag.w);
      l.w = this.drag.w * scale; l.h = this.drag.h * scale;
    } else {
      l.size = Math.max(10, Math.round(this.drag.size + (p.x - this.drag.start.x) / 8));
    }
    this.render();
  }

  layerMarkup(l, forExport = false) {
    if (l.type === 'image') {
      const tf = l.flip ? ` transform="translate(${2 * l.x + l.w} 0) scale(-1 1)"` : '';
      return `<image data-id="${l.id}" href="${l.href}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" preserveAspectRatio="${l.slice ? 'xMidYMid slice' : 'xMidYMid meet'}"${tf}/>`;
    }
    const lines = wrap(l.text, Math.max(10, Math.floor((W - l.x - 20) / (l.size * 0.52))));
    const tspans = lines.map((t, i) => `<tspan x="${l.x}" dy="${i ? 1.25 : 0}em">${esc(t)}</tspan>`).join('');
    const y = l.y - (lines.length - 1) * l.size * 1.25;
    return `<text data-id="${l.id}" x="${l.x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="${l.size}" fill="${l.color}"${forExport ? '' : ' style="cursor:move"'}>${tspans}</text>`;
  }

  serialize() {
    const body = this.layers.map((l) => this.layerMarkup(l, true)).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">\n<rect width="100%" height="100%" fill="${this.bg}"/>\n${body}\n</svg>`;
  }

  render() {
    const layers = this.layers.map((l) => this.layerMarkup(l)).join('');
    this.svg.innerHTML = `<rect width="${W}" height="${H}" fill="${this.bg}"/>${layers}`;
    if (!this.layers.length) {
      this.svg.insertAdjacentHTML('beforeend', `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#999" font-size="20" font-family="sans-serif">Add materials to start composing</text>`);
    }
    const l = this.sel();
    const tools = this.root.querySelector('.text-tools');
    tools.classList.toggle('hidden', l?.type !== 'text');
    if (l?.type === 'text') {
      const t = this.root.querySelector('[data-act="text"]');
      if (document.activeElement !== t) t.value = l.text;
      this.root.querySelector('[data-act="size"]').value = l.size;
    }
    if (l) {
      const node = this.svg.querySelector(`[data-id="${l.id}"]`);
      const b = node.getBBox();
      this.svg.insertAdjacentHTML('beforeend',
        `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="none" stroke="#3b6cf6" stroke-dasharray="6 4" pointer-events="none"/>`
        + `<rect data-handle="1" x="${b.x + b.width - 8}" y="${b.y + b.height - 8}" width="16" height="16" fill="#3b6cf6" style="cursor:nwse-resize"/>`);
    }
  }

  async exportPng() {
    const img = new Image();
    img.src = this.svgDataUrl(this.serialize());
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    canvas.getContext('2d').drawImage(img, 0, 0, W * 2, H * 2);
    canvas.toBlob((blob) => this.download('illustration.png', blob), 'image/png');
  }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}
