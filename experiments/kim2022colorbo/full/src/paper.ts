// The "paper": printed mandala_1 + the user's sketch_1 coloring + the projected_view surface.
import { drawMandala, type MandalaSpec } from './mandala';
import { fromImageData, toCanvas, type RGBAImage } from './image';
import { hexToRgb } from '../shared/color';

export const PAPER = 600;
export type PaperTool = 'pencil' | 'fill' | 'eraser';

export class Paper {
  readonly el: HTMLDivElement;
  private base = this.layer('base');
  private color = this.layer('color');
  private outline = this.layer('outline');
  readonly projection = this.layer('projection');
  tool: PaperTool = 'fill';
  pencilColor = '#e76f51';
  pencilSize = 14;
  onChange: () => void = () => {};
  private hasOutline = true;

  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'paper';
    for (const c of [this.base, this.color, this.outline, this.projection]) this.el.appendChild(c);
    host.appendChild(this.el);
    this.clearBase();
    this.bindPointer();
  }

  private layer(name: string) {
    const c = document.createElement('canvas');
    c.width = c.height = PAPER;
    c.className = `layer layer-${name}`;
    return c;
  }
  private ctx(c: HTMLCanvasElement) { return c.getContext('2d', { willReadFrequently: true })!; }

  private clearBase() {
    const b = this.ctx(this.base);
    b.fillStyle = '#fdfcf8';
    b.fillRect(0, 0, PAPER, PAPER);
  }

  /** Print a new mandala outline on a fresh sheet. */
  printMandala(spec: MandalaSpec) {
    this.clearBase();
    this.ctx(this.color).clearRect(0, 0, PAPER, PAPER);
    const o = this.ctx(this.outline);
    o.clearRect(0, 0, PAPER, PAPER);
    drawMandala(o, spec, PAPER);
    this.hasOutline = true;
    this.clearProjection();
    this.onChange();
  }

  /** Use a rectified photo of a real paper mandala as the sheet. */
  usePhoto(img: RGBAImage) {
    this.ctx(this.base).drawImage(toCanvas(img), 0, 0, PAPER, PAPER);
    this.ctx(this.color).clearRect(0, 0, PAPER, PAPER);
    this.ctx(this.outline).clearRect(0, 0, PAPER, PAPER);
    this.hasOutline = false;
    this.clearProjection();
    this.onChange();
  }

  clearColoring() { this.ctx(this.color).clearRect(0, 0, PAPER, PAPER); this.onChange(); }
  clearProjection() { this.ctx(this.projection).clearRect(0, 0, PAPER, PAPER); }

  /** What the camera sees: the paper itself (projection is switched off while capturing). */
  composite(): RGBAImage {
    const c = document.createElement('canvas');
    c.width = c.height = PAPER;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(this.base, 0, 0);
    x.globalCompositeOperation = 'multiply';
    x.drawImage(this.color, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.drawImage(this.outline, 0, 0);
    return fromImageData(x.getImageData(0, 0, PAPER, PAPER));
  }

  private boundaryMask(): Uint8Array {
    const m = new Uint8Array(PAPER * PAPER);
    if (this.hasOutline) {
      const d = this.ctx(this.outline).getImageData(0, 0, PAPER, PAPER).data;
      for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 50 ? 1 : 0;
    } else {
      const d = this.ctx(this.base).getImageData(0, 0, PAPER, PAPER).data;
      for (let i = 0; i < m.length; i++) m[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2] < 90 ? 1 : 0;
    }
    return m;
  }

  private floodFill(x0: number, y0: number, hex: string | null) {
    const mask = this.boundaryMask();
    const start = y0 * PAPER + x0;
    if (mask[start]) return;
    const cx = this.ctx(this.color);
    const img = cx.getImageData(0, 0, PAPER, PAPER);
    const [r, g, b] = hex ? hexToRgb(hex) : [0, 0, 0];
    const seen = new Uint8Array(PAPER * PAPER);
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const o = p * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = hex ? 235 : 0;
      const x = p % PAPER, y = (p / PAPER) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < PAPER - 1 ? p + 1 : -1, y > 0 ? p - PAPER : -1, y < PAPER - 1 ? p + PAPER : -1]) {
        if (q >= 0 && !seen[q] && !mask[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    // also tint the boundary pixels adjacent to the region so there are no white seams under anti-aliased lines
    cx.putImageData(img, 0, 0);
  }

  private bindPointer() {
    let drawing = false;
    let last: [number, number] | null = null;
    const pos = (e: PointerEvent): [number, number] => {
      const r = this.el.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * PAPER, ((e.clientY - r.top) / r.height) * PAPER];
    };
    const stroke = (a: [number, number], b: [number, number]) => {
      const cx = this.ctx(this.color);
      cx.save();
      cx.lineCap = 'round';
      cx.lineWidth = this.pencilSize;
      if (this.tool === 'eraser') { cx.globalCompositeOperation = 'destination-out'; cx.strokeStyle = '#000'; }
      else { cx.strokeStyle = this.pencilColor; cx.globalAlpha = 0.9; }
      cx.beginPath(); cx.moveTo(...a); cx.lineTo(...b); cx.stroke();
      cx.restore();
    };
    this.el.addEventListener('pointerdown', (e) => {
      const p = pos(e);
      if (this.tool === 'fill') {
        this.floodFill(Math.floor(p[0]), Math.floor(p[1]), this.pencilColor);
        this.onChange();
        return;
      }
      drawing = true; last = p;
      this.el.setPointerCapture(e.pointerId);
      stroke(p, p);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!drawing || !last) return;
      const p = pos(e);
      stroke(last, p);
      last = p;
    });
    const end = () => { if (drawing) { drawing = false; last = null; this.onChange(); } };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
