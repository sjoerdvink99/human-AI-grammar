// P5 [tool modify] r3_2 + r30 -> r3_3: deterministic find/replace across the collection.
import type { EditSpec, Variant } from './types.ts';
import { tryParse } from './js.ts';

export function applyEdit(variants: Variant[], spec: EditSpec, picked: string[] = []): { variants: Variant[]; changed: string[] } {
  if (!spec.find) return { variants, changed: [] };
  const pattern = spec.regex ? new RegExp(spec.find, 'g') : new RegExp(spec.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  const changed: string[] = [];
  const out = variants.map((v) => {
    if (spec.scope === 'picked' && !picked.includes(v.id)) return v;
    const code = v.code.replace(pattern, spec.replace);
    if (code === v.code) return v;
    changed.push(v.id);
    return { ...v, code, origin: v.origin, parseError: tryParse(code).error };
  });
  return { variants: out, changed };
}
