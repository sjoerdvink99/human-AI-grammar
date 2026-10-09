// mandala_1: the printed mandala outline being colored (procedurally generated line art).
export type RingKind = 'cells' | 'petals' | 'round' | 'double' | 'dots' | 'zigzag';
export interface Ring { r0: number; r1: number; kind: RingKind; n: number; rot: number; }
export interface MandalaSpec { seed: number; rings: Ring[]; centerR: number; }

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function generateMandala(seed: number): MandalaSpec {
  const r = rng(seed);
  const kinds: RingKind[] = ['cells', 'petals', 'round', 'double', 'dots', 'zigzag'];
  const counts = [6, 8, 10, 12, 16];
  const centerR = 0.09 + r() * 0.04;
  const rings: Ring[] = [];
  let r0 = centerR;
  const nRings = 6 + Math.floor(r() * 2);
  for (let i = 0; i < nRings; i++) {
    const remaining = 0.97 - r0;
    const w = i === nRings - 1 ? remaining : (remaining / (nRings - i)) * (0.8 + r() * 0.4);
    const kind = i === 0 ? 'petals' : kinds[Math.floor(r() * kinds.length)];
    const n = counts[Math.min(counts.length - 1, Math.floor(i / 1.5) + Math.floor(r() * 2))];
    rings.push({ r0, r1: r0 + w, kind, n, rot: r() < 0.5 ? 0 : Math.PI / n });
    r0 += w;
  }
  return { seed, rings, centerR };
}

/** Draws the outline (black lines on transparent) into ctx, mandala centred in a size×size square. */
export function drawMandala(ctx: CanvasRenderingContext2D, spec: MandalaSpec, size: number, lineWidth = 3) {
  const c = size / 2, R = size * 0.47;
  ctx.save();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  const P = (rad: number, th: number): [number, number] => [c + rad * R * Math.cos(th), c + rad * R * Math.sin(th)];
  const circle = (rad: number) => { ctx.beginPath(); ctx.arc(c, c, rad * R, 0, Math.PI * 2); ctx.stroke(); };

  circle(spec.centerR);
  circle(spec.centerR * 0.45);
  for (const ring of spec.rings) {
    const { r0, r1, n, rot } = ring;
    const step = (Math.PI * 2) / n;
    circle(r0);
    circle(r1);
    for (let k = 0; k < n; k++) {
      const th = rot + k * step;
      const a = P(r0, th - step / 2), b = P(r0, th + step / 2), tip = P(r1, th);
      switch (ring.kind) {
        case 'cells': {
          ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...P(r1, th - step / 2)); ctx.stroke();
          const mid = (r0 + r1) / 2;
          ctx.beginPath(); ctx.arc(...P(mid, th), (r1 - r0) * R * 0.22, 0, Math.PI * 2); ctx.stroke();
          break;
        }
        case 'petals':
        case 'double': {
          const ctrl = (rad: number, off: number) => P(rad, th + off);
          ctx.beginPath(); ctx.moveTo(...a);
          ctx.quadraticCurveTo(...ctrl((r0 + r1) / 2, -step * 0.45), ...tip);
          ctx.quadraticCurveTo(...ctrl((r0 + r1) / 2, step * 0.45), ...b);
          ctx.stroke();
          if (ring.kind === 'double') {
            const rr1 = r0 + (r1 - r0) * 0.62;
            ctx.beginPath(); ctx.moveTo(...P(r0, th - step / 4));
            ctx.quadraticCurveTo(...P((r0 + rr1) / 2, th - step * 0.22), ...P(rr1, th));
            ctx.quadraticCurveTo(...P((r0 + rr1) / 2, th + step * 0.22), ...P(r0, th + step / 4));
            ctx.stroke();
          }
          break;
        }
        case 'round': {
          ctx.beginPath(); ctx.moveTo(...a);
          ctx.bezierCurveTo(...P(r1 * 1.0, th - step * 0.55), ...P(r1 * 1.0, th + step * 0.55), ...b);
          ctx.stroke();
          break;
        }
        case 'dots': {
          const mid = (r0 + r1) / 2;
          ctx.beginPath(); ctx.arc(...P(mid, th), Math.min((r1 - r0) * R * 0.32, step * mid * R * 0.3), 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...P(r1, th - step / 2)); ctx.stroke();
          break;
        }
        case 'zigzag': {
          ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...tip); ctx.lineTo(...b); ctx.stroke();
          break;
        }
      }
    }
  }
  ctx.restore();
}
