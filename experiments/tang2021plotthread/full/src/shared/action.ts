// layout_action: schema, validation, and the layout serialization used to build the model's context.
import type { Layout, LayoutAction, StoryScript } from './types.ts';
import { GROUP_GAP, INNER_GAP, orderAt } from './optimizer.ts';

/** JSON schema given to the model for structured output. */
export const LAYOUT_ACTION_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['order', 'bend', 'straighten', 'space'] },
    above: { type: 'string', description: 'order: character id to place above' },
    below: { type: 'string', description: 'order: character id to place below' },
    character: { type: 'string', description: 'bend / straighten / space: character id' },
    t: { type: 'integer', description: 'bend: time index' },
    y: { type: 'number', description: 'bend: target y' },
    t0: { type: 'integer', description: 'order / straighten / space: first time index' },
    t1: { type: 'integer', description: 'order / straighten / space: last time index' },
    gap: { type: 'number', description: `space: gap below the character group (default ${GROUP_GAP}, min ${INNER_GAP})` },
    rationale: { type: 'string', description: 'one short sentence on why this action brings the layout closer to the designer layout' },
  },
  required: ['type', 'rationale'],
} as const;

/** Validate a model-produced action against the script; returns the normalized action or throws. */
export function validateAction(raw: unknown, script: StoryScript, T: number): LayoutAction {
  if (!raw || typeof raw !== 'object') throw new Error('action must be an object');
  const a = raw as Record<string, unknown>;
  const ids = new Set(script.characters.map((c) => c.id));
  const char = (k: string) => {
    const v = String(a[k] ?? '');
    if (!ids.has(v)) throw new Error(`"${k}" must be one of the character ids, got "${v}"`);
    return v;
  };
  const time = (k: string) => {
    const v = Number(a[k]);
    if (!Number.isInteger(v) || v < 0 || v >= T) throw new Error(`"${k}" must be an integer time index in 0..${T - 1}`);
    return v;
  };
  const rationale = typeof a.rationale === 'string' ? a.rationale.slice(0, 300) : undefined;
  const range = () => {
    const t0 = time('t0');
    const t1 = time('t1');
    if (t1 < t0) throw new Error('"t1" must be >= "t0"');
    return { t0, t1 };
  };
  switch (a.type) {
    case 'order': {
      const above = char('above');
      const below = char('below');
      if (above === below) throw new Error('"above" and "below" must differ');
      return { type: 'order', above, below, ...range(), rationale };
    }
    case 'bend': {
      const y = Number(a.y);
      if (!Number.isFinite(y)) throw new Error('"y" must be a number');
      return { type: 'bend', character: char('character'), t: time('t'), y: Math.round(y), rationale };
    }
    case 'straighten':
      return { type: 'straighten', character: char('character'), ...range(), rationale };
    case 'space': {
      const gap = Number(a.gap);
      if (!Number.isFinite(gap) || gap < INNER_GAP || gap > 400) throw new Error(`"gap" must be a number in ${INNER_GAP}..400`);
      return { type: 'space', character: char('character'), ...range(), gap: Math.round(gap), rationale };
    }
    default:
      throw new Error('"type" must be one of order, bend, straighten, space');
  }
}

/** Compact textual description of a layout's geometry (what the model "sees"). */
export function describeLayoutGeometry(layout: Layout): string {
  const lines: string[] = [];
  for (let t = 0; t < layout.T; t++) {
    const parts = layout.groups[t].map((g) => `[${g.map((c) => `${c}@${Math.round(layout.y[c][t]!)}`).join(' ')}]`);
    lines.push(`t${t}: ${orderAt(layout, t).map((c) => `${c}@${Math.round(layout.y[c][t]!)}`).join(' ')}   groups ${parts.join(' ')}`);
  }
  const m = layout.metrics;
  lines.push(`metrics: crossings=${m.crossings} wiggles=${m.wiggles} wiggle_distance=${m.wiggleDistance} height=${m.height}`);
  return lines.join('\n');
}

/** Pairwise order differences between two layouts, as hints of where they disagree. */
export function describeDifferences(target: Layout, current: Layout): string {
  const out: string[] = [];
  for (let t = 0; t < Math.min(target.T, current.T); t++) {
    const a = orderAt(target, t);
    const b = orderAt(current, t);
    const pos = new Map(b.map((c, i) => [c, i]));
    const diffs: string[] = [];
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++)
        if ((pos.get(a[i]) ?? 0) > (pos.get(a[j]) ?? 0)) diffs.push(`${a[i]} above ${a[j]}`);
    const dy: string[] = [];
    for (const c of a) {
      const d = (target.y[c][t] ?? 0) - (current.y[c][t] ?? 0);
      if (Math.abs(d) >= 20) dy.push(`${c}:${d > 0 ? '+' : ''}${Math.round(d)}`);
    }
    if (diffs.length || dy.length)
      out.push(`t${t}: designer has ${diffs.length ? diffs.join(', ') : 'same order'}${dy.length ? `; y offsets designer-minus-current ${dy.join(' ')}` : ''}`);
  }
  return out.length ? out.join('\n') : 'No differences in order; positions within 20 units.';
}

/** A similarity score in 0..1 between two layouts (shown next to suggestions). */
export function layoutSimilarity(a: Layout, b: Layout): number {
  let agree = 0;
  let total = 0;
  for (let t = 0; t < Math.min(a.T, b.T); t++) {
    const oa = orderAt(a, t);
    const pb = new Map(orderAt(b, t).map((c, i) => [c, i]));
    for (let i = 0; i < oa.length; i++)
      for (let j = i + 1; j < oa.length; j++) {
        total++;
        if ((pb.get(oa[i]) ?? 0) < (pb.get(oa[j]) ?? 0)) agree++;
      }
  }
  return total ? agree / total : 1;
}
