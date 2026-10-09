// Procedurally generated demo collection (r1) with annotations (r2) on the first half.
// Synthetic "leaf spot" images: green leaves with brown lesions surrounded by a yellow halo.
import type { Annotation, CollectionImage } from "../types.ts";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const DEMO_COLLECTION_NAME = "Synthetic leaf-spot set";

export function generateDemo(count = 10, annotated = 5): { images: CollectionImage[]; annotations: Annotation[] } {
  const images: CollectionImage[] = [];
  const annotations: Annotation[] = [];
  const W = 480, H = 360;
  for (let k = 0; k < count; k++) {
    const r = rng(1000 + k * 77);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    // background: soil / table texture
    ctx.fillStyle = `hsl(${30 + r() * 20}, 20%, ${78 + r() * 8}%)`;
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = `rgba(90,70,50,${r() * 0.08})`;
      ctx.fillRect(r() * W, r() * H, 2, 2);
    }
    // leaf
    const cx = W / 2 + (r() - 0.5) * 40, cy = H / 2 + (r() - 0.5) * 30;
    const rx = 170 + r() * 30, ry = 105 + r() * 25, rot = (r() - 0.5) * 0.6;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    const grad = ctx.createLinearGradient(-rx, -ry, rx, ry);
    const hue = 95 + r() * 25;
    grad.addColorStop(0, `hsl(${hue}, 55%, 38%)`);
    grad.addColorStop(1, `hsl(${hue + 10}, 50%, 30%)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `hsla(${hue}, 40%, 60%, 0.6)`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.lineTo(rx, 0);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let v = -4; v <= 4; v++) {
      if (v === 0) continue;
      ctx.beginPath();
      ctx.moveTo(v * rx * 0.2, 0);
      ctx.lineTo(v * rx * 0.2 + rx * 0.18, ry * 0.8);
      ctx.moveTo(v * rx * 0.2, 0);
      ctx.lineTo(v * rx * 0.2 + rx * 0.18, -ry * 0.8);
      ctx.stroke();
    }
    ctx.restore();
    // lesions
    const nSpots = 1 + Math.floor(r() * 4);
    for (let s = 0; s < nSpots; s++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.65;
      const lx = cx + Math.cos(a) * rx * d * Math.cos(rot) - Math.sin(a) * ry * d * Math.sin(rot);
      const ly = cy + Math.cos(a) * rx * d * Math.sin(rot) + Math.sin(a) * ry * d * Math.cos(rot);
      const rad = 12 + r() * 22;
      const halo = ctx.createRadialGradient(lx, ly, rad * 0.5, lx, ly, rad * 1.5);
      halo.addColorStop(0, "rgba(220,200,60,0.9)");
      halo.addColorStop(1, "rgba(220,200,60,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(lx, ly, rad * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `hsl(${20 + r() * 15}, 55%, ${22 + r() * 10}%)`;
      ctx.beginPath();
      ctx.ellipse(lx, ly, rad, rad * (0.7 + r() * 0.3), r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 25; i++) {
        ctx.fillStyle = `rgba(40,20,10,${r() * 0.5})`;
        ctx.fillRect(lx + (r() - 0.5) * rad * 1.4, ly + (r() - 0.5) * rad * 1.2, 2, 2);
      }
      if (k < annotated) {
        const m = rad * 1.05;
        annotations.push({
          id: `ann_${k}_${s}`,
          imageId: `demo_${k + 1}`,
          x: Math.max(0, (lx - m) / W),
          y: Math.max(0, (ly - m) / H),
          w: Math.min(1, (2 * m) / W),
          h: Math.min(1, (2 * m) / H),
        });
      }
    }
    images.push({
      id: `demo_${k + 1}`,
      name: `leaf_${String(k + 1).padStart(2, "0")}.png`,
      src: c.toDataURL("image/png"),
      width: W,
      height: H,
    });
  }
  return { images, annotations };
}
