import type { FigurineSample, Layout, Point, TrackedMotion, Figurine } from '../types';
import { dist, regionAt, uid } from './geometry';

export const MIN_DISPLACEMENT = 12;

/**
 * [tool_2 extract] figurine_motions_1 -> tracked_motions_1
 * Splits raw samples into grab-to-release segments per figurine, smooths and
 * thins the path, resolves start/end regions, and drops jitter.
 */
export function trackMotions(samples: FigurineSample[], layout: Layout): TrackedMotion[] {
  const out: TrackedMotion[] = [];
  for (const fig of ['human', 'robot'] as Figurine[]) {
    const s = samples.filter((p) => p.figurine === fig).sort((a, b) => a.t - b.t);
    let seg: FigurineSample[] = [];
    const flush = () => {
      if (seg.length >= 2) {
        const path = thin(smooth(seg.map((p) => ({ x: p.x, y: p.y }))));
        const a = seg[0];
        const b = seg[seg.length - 1];
        if (dist(a, b) >= MIN_DISPLACEMENT) {
          out.push({
            id: uid('mot'),
            figurine: fig,
            tStart: a.t,
            tEnd: b.t,
            from: regionAt(layout, a),
            to: regionAt(layout, b),
            path,
          });
        }
      }
      seg = [];
    };
    for (const p of s) {
      if (p.down) seg.push(p);
      else flush();
    }
    flush();
  }
  return out.sort((a, b) => a.tStart - b.tStart);
}

function smooth(pts: Point[]): Point[] {
  if (pts.length < 3) return pts;
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const a = pts[i - 1];
    const c = pts[i + 1];
    return { x: (a.x + p.x + c.x) / 3, y: (a.y + p.y + c.y) / 3 };
  });
}

function thin(pts: Point[], minStep = 4): Point[] {
  if (pts.length <= 2) return pts.map(round);
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (dist(out[out.length - 1], pts[i]) >= minStep) out.push(pts[i]);
  out.push(pts[pts.length - 1]);
  return out.map(round);
}

const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });
