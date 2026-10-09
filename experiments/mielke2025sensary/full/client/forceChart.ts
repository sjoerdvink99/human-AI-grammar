// Telemetry chart: last 10 s of force_1 (raw) and force_2 (filtered) against target and max force.
interface Sample { t: number; f1: number; f2: number; target: number; max: number }

const WINDOW_MS = 10_000;

export class ForceChart {
  private samples: Sample[] = [];
  private hoverX: number | null = null;
  private css = getComputedStyle(document.documentElement);

  constructor(private canvas: HTMLCanvasElement, private tip: HTMLElement) {
    canvas.addEventListener('pointermove', (e) => { this.hoverX = e.offsetX; });
    canvas.addEventListener('pointerleave', () => { this.hoverX = null; this.tip.classList.add('hidden'); });
  }

  push(s: Sample) {
    this.samples.push(s);
    const cutoff = s.t - WINDOW_MS - 500;
    while (this.samples.length && this.samples[0].t < cutoff) this.samples.shift();
  }

  draw() {
    const c = this.canvas;
    const dpr = devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const last = this.samples[this.samples.length - 1];
    if (!last) return;
    const pad = { l: 28, r: 6, t: 6, b: 16 };
    const yMax = Math.ceil((last.max + 5) / 5) * 5;
    const x = (t: number) => pad.l + ((t - (last.t - WINDOW_MS)) / WINDOW_MS) * (w - pad.l - pad.r);
    const y = (f: number) => pad.t + (1 - Math.max(-2, Math.min(f, yMax)) / yMax) * (h - pad.t - pad.b);
    const sec = this.css.getPropertyValue('--text-secondary').trim() || '#9c9c9c';

    // recessive grid + axis labels
    ctx.font = '10px system-ui'; ctx.fillStyle = sec; ctx.strokeStyle = '#2b2e31'; ctx.lineWidth = 1;
    for (let f = 0; f <= yMax; f += 10) {
      ctx.beginPath(); ctx.moveTo(pad.l, y(f)); ctx.lineTo(w - pad.r, y(f)); ctx.stroke();
      ctx.fillText(`${f}`, 4, y(f) + 3);
    }
    ctx.fillText('N', 4, pad.t + 8);
    ctx.fillText('−10 s', pad.l, h - 3);
    ctx.fillText('now', w - pad.r - 20, h - 3);

    // reference lines
    const ref = (val: number, color: string) => {
      ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(pad.l, y(val)); ctx.lineTo(w - pad.r, y(val)); ctx.stroke(); ctx.restore();
    };
    ref(last.target, sec);
    ref(last.max, this.css.getPropertyValue('--above').trim() || '#ef4444');

    const line = (key: 'f1' | 'f2', color: string, width: number) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
      ctx.beginPath();
      this.samples.forEach((s, i) => (i ? ctx.lineTo(x(s.t), y(s[key])) : ctx.moveTo(x(s.t), y(s[key]))));
      ctx.stroke();
    };
    line('f1', this.css.getPropertyValue('--series-2').trim() || '#e76624', 1);
    line('f2', this.css.getPropertyValue('--series-1').trim() || '#338ced', 2);

    // hover crosshair + tooltip
    if (this.hoverX !== null && this.hoverX > pad.l) {
      const tAt = last.t - WINDOW_MS + ((this.hoverX - pad.l) / (w - pad.l - pad.r)) * WINDOW_MS;
      let best = this.samples[0];
      for (const s of this.samples) if (Math.abs(s.t - tAt) < Math.abs(best.t - tAt)) best = s;
      const bx = x(best.t);
      ctx.strokeStyle = '#666'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx, pad.t); ctx.lineTo(bx, h - pad.b); ctx.stroke();
      this.tip.classList.remove('hidden');
      this.tip.style.left = `${Math.min(bx + 8, w - 150)}px`;
      this.tip.textContent = `${((best.t - last.t) / 1000).toFixed(1)} s · filtered ${best.f2.toFixed(1)} N · raw ${best.f1.toFixed(1)} N · target ${best.target.toFixed(1)} N`;
    }
  }
}
