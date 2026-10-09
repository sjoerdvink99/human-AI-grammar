// P8 [tool_1 extract]: deterministically combine the selected nodes' code (r21) with an operator (r22) into r23.
import type { Code, CombineOp } from './types';
import { parseSpec, pretty } from './spec';

type Spec = Record<string, unknown>;
const TOP_LEVEL_ONLY = ['$schema', 'config', 'autosize', 'padding', 'background', 'params'];

function stripTopLevel(spec: Spec): Spec {
  const copy: Spec = { ...spec };
  for (const k of TOP_LEVEL_ONLY) if (k !== 'params') delete copy[k];
  return copy;
}

/** Turn a spec into a list of unit layers (for `layer`). */
function toLayers(spec: Spec): Spec[] {
  if (Array.isArray(spec.layer)) {
    const shared: Spec = {};
    for (const k of ['data', 'transform', 'encoding']) if (spec[k] !== undefined) shared[k] = spec[k];
    return (spec.layer as Spec[]).map((l) => ({
      ...l,
      data: l.data ?? shared.data,
      transform: [...((shared.transform as unknown[]) ?? []), ...((l.transform as unknown[]) ?? [])],
      encoding: { ...((shared.encoding as Spec) ?? {}), ...((l.encoding as Spec) ?? {}) },
    })).map((l) => {
      const out: Spec = { ...l };
      if ((out.transform as unknown[]).length === 0) delete out.transform;
      return out;
    });
  }
  if (spec.mark === undefined) {
    throw new Error('Only single-view or layered charts can be layered (found a concat/facet/repeat chart). Use hconcat or vconcat instead.');
  }
  const unit: Spec = {};
  for (const k of ['data', 'transform', 'mark', 'encoding', 'params', 'name']) if (spec[k] !== undefined) unit[k] = spec[k];
  return [unit];
}

export function combineSpecs(codes: Code[], op: CombineOp): Code {
  if (codes.length < 2) throw new Error('Select at least two charts to combine');
  const specs = codes.map(parseSpec);
  const out: Spec = { $schema: 'https://vega.github.io/schema/vega-lite/v5.json' };
  const first = specs[0];
  if (first.config) out.config = first.config;
  if (op === 'layer') {
    out.layer = specs.flatMap(toLayers);
    if (first.width !== undefined) out.width = first.width;
    if (first.height !== undefined) out.height = first.height;
    out.resolve = { scale: { color: 'independent' } };
  } else {
    out[op] = specs.map(stripTopLevel);
  }
  return pretty(out);
}
