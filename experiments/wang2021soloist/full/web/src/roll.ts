// Piano-roll canvas renderer used for the reference-notes strip and the feedback overlay.
import type { Note } from "./api";

export interface RollLayer { notes: Note[]; color: string | ((n: Note) => string); height: number; label?: boolean }
export interface Band { start: number; end: number; color: string; text?: string }

export interface RollOptions {
  t0: number; t1: number;
  layers: RollLayer[];
  bands?: Band[];
  cursor?: number | null;
  axis?: boolean;          // pitch labels + time ticks
  pad?: number;            // semitones above/below
}

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const midiName = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

export function drawRoll(canvas: HTMLCanvasElement, o: RollOptions): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const all = o.layers.flatMap((l) => l.notes);
  const pad = o.pad ?? 2;
  let lo = Math.min(...all.map((n) => n.midi)) - pad;
  let hi = Math.max(...all.map((n) => n.midi)) + pad;
  if (!isFinite(lo)) { lo = 52; hi = 76; }
  const left = o.axis ? 40 : 0, bottom = o.axis ? 18 : 0;
  const pw = w - left, ph = h - bottom;
  const span = Math.max(1e-6, o.t1 - o.t0);
  const x = (t: number) => left + ((t - o.t0) / span) * pw;
  const rowH = ph / (hi - lo + 1);
  const y = (m: number) => (hi - m) * rowH;

  // pitch grid
  for (let m = lo; m <= hi; m++) {
    const black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
    ctx.fillStyle = black ? "rgba(0,0,0,0.045)" : "rgba(0,0,0,0)";
    ctx.fillRect(left, y(m), pw, rowH);
    if (o.axis && (rowH >= 9 || m % 12 === 0 || m % 12 === 4 || m % 12 === 7)) {
      ctx.fillStyle = "#6b7280"; ctx.font = "10px system-ui"; ctx.textBaseline = "middle";
      ctx.fillText(midiName(m), 2, y(m) + rowH / 2);
    }
  }
  // error / highlight bands
  for (const b of o.bands ?? []) {
    ctx.fillStyle = b.color;
    ctx.fillRect(x(b.start), 0, Math.max(2, x(b.end) - x(b.start)), ph);
    if (b.text) {
      ctx.fillStyle = "#b42318"; ctx.font = "10px system-ui"; ctx.textBaseline = "top";
      ctx.fillText(b.text, x(b.start) + 2, 2);
    }
  }
  // notes
  for (const layer of o.layers) {
    for (const n of layer.notes) {
      const c = typeof layer.color === "function" ? layer.color(n) : layer.color;
      const hh = Math.max(2, rowH * layer.height);
      const yy = y(n.midi) + (rowH - hh) / 2;
      ctx.fillStyle = c;
      ctx.fillRect(x(n.start), yy, Math.max(2, x(n.end) - x(n.start) - 1), hh);
      if (layer.label && x(n.end) - x(n.start) > 22 && hh >= 9) {
        ctx.fillStyle = "#fff"; ctx.font = "9px system-ui"; ctx.textBaseline = "middle";
        ctx.fillText(n.name, x(n.start) + 2, yy + hh / 2);
      }
    }
  }
  // time axis
  if (o.axis) {
    ctx.fillStyle = "#6b7280"; ctx.font = "10px system-ui"; ctx.textBaseline = "top";
    const step = span > 20 ? 5 : span > 8 ? 2 : span > 3 ? 1 : 0.5;
    for (let t = Math.ceil(o.t0 / step) * step; t <= o.t1; t += step) {
      ctx.fillRect(x(t), ph, 1, 4);
      ctx.fillText(`${(t - o.t0).toFixed(step < 1 ? 1 : 0)}s`, x(t) + 2, ph + 4);
    }
  }
  if (o.cursor != null && o.cursor >= o.t0 && o.cursor <= o.t1) {
    ctx.fillStyle = "#111827";
    ctx.fillRect(x(o.cursor), 0, 1.5, ph);
  }
}
