// tool translate: edit_gesture / refinement (spatial) -> layout_constraint / refinement_constraint (record)
import type { EditGesture, Layout, LayoutConstraint } from './types.ts';
import { aliveRange, groupIndexOf, INNER_GAP, orderAt } from './optimizer.ts';

const present = (l: Layout, c: string, t: number) => l.y[c]?.[t] != null;

export function gestureToConstraints(g: EditGesture, layout: Layout): LayoutConstraint[] {
  const c = g.character;
  if (!present(layout, c, g.t)) return [];
  const lo = Math.min(g.t, g.toT);
  const hi = Math.max(g.t, g.toT);
  switch (g.mode) {
    case 'reorder': {
      const yc = layout.y[c][g.t]!;
      const others = orderAt(layout, g.t).filter((o) => o !== c);
      const passed = g.toY > yc
        ? others.filter((o) => layout.y[o][g.t]! > yc && layout.y[o][g.t]! <= g.toY)
        : others.filter((o) => layout.y[o][g.t]! < yc && layout.y[o][g.t]! >= g.toY);
      return passed.map((o) => {
        let t0 = lo;
        let t1 = hi;
        if (lo === hi) {
          // extend over the run where both lines exist and keep the same grouping relation
          const same = (t: number) => groupIndexOf(layout, c, t) === groupIndexOf(layout, o, t);
          const rel = same(g.t);
          while (t0 - 1 >= 0 && present(layout, c, t0 - 1) && present(layout, o, t0 - 1) && same(t0 - 1) === rel) t0--;
          while (t1 + 1 < layout.T && present(layout, c, t1 + 1) && present(layout, o, t1 + 1) && same(t1 + 1) === rel) t1++;
        }
        return g.toY > yc
          ? { type: 'order' as const, above: o, below: c, t0, t1 }
          : { type: 'order' as const, above: c, below: o, t0, t1 };
      });
    }
    case 'bend':
      return [{ type: 'bend', character: c, t: g.t, y: Math.round(g.toY) }];
    case 'straighten': {
      if (lo === hi) {
        const r = aliveRange(layout, c);
        if (!r) return [];
        return [{ type: 'straighten', character: c, t0: r[0], t1: r[1] }];
      }
      return [{ type: 'straighten', character: c, t0: lo, t1: hi }];
    }
    case 'space': {
      const gi = groupIndexOf(layout, c, g.t);
      const grp = layout.groups[g.t][gi];
      const next = layout.groups[g.t][gi + 1];
      if (!grp || !next) return [];
      const current = layout.y[next[0]][g.t]! - layout.y[grp[grp.length - 1]][g.t]!;
      const gap = Math.max(INNER_GAP, Math.round(current + (g.toY - g.fromY)));
      return [{ type: 'space', character: c, t0: lo, t1: hi, gap }];
    }
  }
}

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 <= b1 && b0 <= a1;

/** Add new constraints, dropping older ones they contradict or supersede. */
export function mergeConstraints(existing: LayoutConstraint[], added: LayoutConstraint[]): LayoutConstraint[] {
  let out = [...existing];
  for (const n of added) {
    out = out.filter((o) => {
      if (n.type === 'order' && o.type === 'order') {
        const samePair = (o.above === n.above && o.below === n.below) || (o.above === n.below && o.below === n.above);
        return !(samePair && overlaps(o.t0, o.t1, n.t0, n.t1));
      }
      if (n.type === 'bend' && o.type === 'bend') return !(o.character === n.character && o.t === n.t);
      if (n.type === 'straighten' && o.type === 'straighten')
        return !(o.character === n.character && o.t0 === n.t0 && o.t1 === n.t1);
      if (n.type === 'space' && o.type === 'space')
        return !(o.character === n.character && overlaps(o.t0, o.t1, n.t0, n.t1));
      return true;
    });
    out.push(n);
  }
  return out;
}

export function describeConstraint(c: LayoutConstraint, name: (id: string) => string = (x) => x): string {
  const range = (a: number, b: number) => (a === b ? `t${a}` : `t${a}–t${b}`);
  switch (c.type) {
    case 'order':
      return `Keep ${name(c.above)} above ${name(c.below)} (${range(c.t0, c.t1)})`;
    case 'bend':
      return `Bend ${name(c.character)} to y=${c.y} at t${c.t}`;
    case 'straighten':
      return `Straighten ${name(c.character)} (${range(c.t0, c.t1)})`;
    case 'space':
      return `Gap of ${c.gap} below ${name(c.character)}'s group (${range(c.t0, c.t1)})`;
  }
}
