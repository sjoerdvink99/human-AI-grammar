// tool_2: evaluate (spec -> validation), extract (instruction/spec -> edit context; validation -> error prose)
import Ajv from 'ajv';
import { compile } from 'vega-lite';
import { createRequire } from 'node:module';
import type { ChartSpec, DataSummary, EditContext, Validation } from '../../shared/types.js';

const require = createRequire(import.meta.url);
const schema = require('vega-lite/vega-lite-schema.json');

const ajv = new Ajv({ strict: false, allErrors: false, validateFormats: false });
const validateSchema = ajv.compile(schema);

/** Collects every `field` reference in the spec (encodings, transforms, layers). */
export function collectFields(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) node.forEach((n) => collectFields(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'field' || k === 'groupby') && typeof v === 'string') out.add(v);
      else if (k === 'groupby' && Array.isArray(v)) v.forEach((x) => typeof x === 'string' && out.add(x));
      else collectFields(v, out);
    }
  }
  return out;
}

/** Fields created by transforms (as / calculate / aggregate / fold / bin) — legal to reference. */
function derivedFields(spec: ChartSpec): Set<string> {
  const out = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'as') (Array.isArray(v) ? v : [v]).forEach((x) => typeof x === 'string' && out.add(x));
        else walk(v);
      }
    }
  };
  walk((spec as { transform?: unknown }).transform);
  walk((spec as { layer?: unknown }).layer);
  return out;
}

/** tool_2 evaluate: r4 (+ r1 columns) -> r5 */
export function validateSpec(spec: ChartSpec, columns: string[]): Validation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { valid: false, errors: ['Spec is not a JSON object.'], warnings };
  }
  const withData = { ...spec, data: { values: [] } };
  if (!validateSchema(withData)) {
    for (const e of (validateSchema.errors ?? []).slice(0, 5)) {
      errors.push(`Schema: ${e.instancePath || '(root)'} ${e.message}${e.params ? ' ' + JSON.stringify(e.params) : ''}`);
    }
  }
  try {
    compile(withData as never);
  } catch (e) {
    errors.push(`Compile: ${(e as Error).message}`);
  }
  const known = new Set([...columns, ...derivedFields(spec)]);
  for (const f of collectFields(spec)) {
    const base = f.split('.')[0].replace(/\\/g, '');
    if (!known.has(f) && !known.has(base)) errors.push(`Field "${f}" does not exist in the data. Available: ${columns.join(', ')}`);
  }
  if (!('mark' in spec) && !('layer' in spec) && !('concat' in spec) && !('hconcat' in spec) && !('vconcat' in spec) && !('facet' in spec) && !('repeat' in spec))
    errors.push('Spec has no mark, layer or composition.');
  if ('data' in spec) warnings.push('Inline data in the spec is ignored; the uploaded dataset is used.');
  return { valid: errors.length === 0, errors, warnings };
}

/** tool_2 extract (process 6): r5 -> r17 error messages as language */
export function errorsToText(v: Validation): string {
  if (v.valid) return 'The specification is valid.';
  return v.errors.map((e, i) => `${i + 1}. ${e}`).join('\n');
}

/** tool_2 extract (processes 4, 5): r8/r13 + r4 + r2 -> r9 edit context */
export function extractEditContext(instruction: string, spec: ChartSpec, summary: DataSummary): EditContext {
  const lower = instruction.toLowerCase();
  const referenced = summary.fields
    .filter((f) => lower.includes(f.name.toLowerCase()) || lower.includes(f.name.toLowerCase().replace(/_/g, ' ')))
    .map((f) => f.name);
  for (const f of collectFields(spec)) if (!referenced.includes(f)) referenced.push(f);
  const specPaths: string[] = [];
  const walk = (node: unknown, path: string) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
    } else specPaths.push(path);
  };
  walk(spec, '');
  return {
    referencedFields: referenced,
    encodings: ((spec as { encoding?: Record<string, unknown> }).encoding ?? {}),
    mark: (spec as { mark?: unknown }).mark ?? null,
    specPaths: specPaths.slice(0, 80),
    availableFields: summary.fields.map((f) => ({ name: f.name, type: f.type })),
  };
}
