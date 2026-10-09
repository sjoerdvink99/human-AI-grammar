// The chart step record (r5, r6, r11, r14, r15): model_1 builds it one step at a time.
// Step order: columns (select) -> filters -> aggregate -> mark -> encoding -> sort (5 expands).

export const STEPS = ['columns', 'filters', 'aggregate', 'mark', 'encoding', 'sort'];
export const FILTER_OPS = ['==', '!=', '>', '>=', '<', '<=', 'oneOf'];
export const AGG_OPS = ['none', 'count', 'sum', 'mean', 'median', 'min', 'max'];
export const MARKS = ['bar', 'line', 'point', 'area', 'arc', 'rect', 'tick'];
export const CHANNELS = ['x', 'y', 'color', 'size', 'theta', 'column'];
export const COUNT_FIELD = '__count';

/** JSON schema for the value of each step (used for structured model output). */
export const STEP_SCHEMAS = {
  columns: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 },
  filters: {
    type: 'array', maxItems: 3,
    items: {
      type: 'object', additionalProperties: false, required: ['field', 'op', 'value'],
      properties: {
        field: { type: 'string' }, op: { type: 'string', enum: FILTER_OPS },
        value: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'array', items: { type: ['string', 'number'] } }] },
      },
    },
  },
  aggregate: {
    type: 'object', additionalProperties: false, required: ['op', 'field'],
    properties: { op: { type: 'string', enum: AGG_OPS }, field: { type: ['string', 'null'] } },
  },
  mark: { type: 'string', enum: MARKS },
  encoding: {
    type: 'object', additionalProperties: false,
    properties: Object.fromEntries(CHANNELS.map((c) => [c, { type: ['string', 'null'] }])),
  },
  sort: {
    type: 'object', additionalProperties: false, required: ['channel', 'order'],
    properties: { channel: { type: 'string', enum: ['x', 'y', 'none'] }, order: { type: 'string', enum: ['ascending', 'descending'] } },
  },
};

const colOf = (meta, name) => meta.columns.find((c) => c.name === name);

/**
 * Validate one step's value against the table metadata (r3) and the earlier steps.
 * Returns a list of problems (empty = valid). Enforces the representation's constraints in code.
 */
export function validateStep(step, value, steps, meta) {
  const errs = [];
  const cols = steps.columns || [];
  switch (step) {
    case 'columns':
      if (!Array.isArray(value) || !value.length) errs.push('no columns');
      else for (const c of value) if (!colOf(meta, c)) errs.push(`unknown column ${c}`);
      if (new Set(value).size !== value.length) errs.push('duplicate columns');
      break;
    case 'filters':
      if (!Array.isArray(value)) { errs.push('filters must be a list'); break; }
      for (const f of value) {
        const c = colOf(meta, f.field);
        if (!c) errs.push(`filter on unknown column ${f.field}`);
        if (!FILTER_OPS.includes(f.op)) errs.push(`bad filter op ${f.op}`);
        if (f.op === 'oneOf' && !Array.isArray(f.value)) errs.push('oneOf needs a list');
        if (c && c.type === 'quantitative' && ['>', '>=', '<', '<='].includes(f.op) && typeof f.value !== 'number') errs.push(`filter ${f.field} needs a number`);
      }
      break;
    case 'aggregate': {
      if (!value || !AGG_OPS.includes(value.op)) { errs.push('bad aggregate op'); break; }
      if (['sum', 'mean', 'median', 'min', 'max'].includes(value.op)) {
        const c = colOf(meta, value.field);
        if (!c || c.type !== 'quantitative') errs.push(`aggregate ${value.op} needs a quantitative column`);
        else if (!cols.includes(value.field)) errs.push('aggregated column is not selected');
      }
      break;
    }
    case 'mark':
      if (!MARKS.includes(value)) errs.push(`bad mark ${value}`);
      break;
    case 'encoding': {
      if (!value || typeof value !== 'object') { errs.push('bad encoding'); break; }
      const used = Object.entries(value).filter(([, f]) => f);
      if (!used.length) errs.push('empty encoding');
      const allowed = new Set([...cols, ...(steps.aggregate?.op === 'count' ? [COUNT_FIELD] : [])]);
      for (const [ch, f] of used) {
        if (!CHANNELS.includes(ch)) errs.push(`bad channel ${ch}`);
        if (!allowed.has(f)) errs.push(`channel ${ch} uses ${f}, which is not a selected column`);
      }
      const m = steps.mark;
      if (m === 'arc' && !value.theta) errs.push('arc needs theta');
      if (value.theta) {
        const agg = steps.aggregate || {};
        const ok = value.theta === COUNT_FIELD || value.theta === agg.field || colOf(meta, value.theta)?.type === 'quantitative';
        if (!ok) errs.push('theta needs a quantitative or aggregated column');
      }
      if (m !== 'arc' && !value.x && !value.y) errs.push(`${m} needs x or y`);
      if ((m === 'line' || m === 'area') && !(value.x && value.y)) errs.push(`${m} needs x and y`);
      break;
    }
    case 'sort':
      if (!value || !['x', 'y', 'none'].includes(value.channel)) errs.push('bad sort');
      else if (value.channel !== 'none' && !steps.encoding?.[value.channel]) errs.push('sort channel not encoded');
      break;
    default:
      errs.push(`unknown step ${step}`);
  }
  return errs;
}

export function validateSteps(steps, meta) {
  const errs = [];
  const acc = {};
  for (const s of STEPS) {
    if (!(s in steps)) break;
    errs.push(...validateStep(s, steps[s], acc, meta).map((e) => `${s}: ${e}`));
    acc[s] = steps[s];
  }
  return errs;
}

/** The next step a partial record needs, or null when complete. */
export function nextStep(steps) {
  return STEPS.find((s) => !(s in steps)) || null;
}

/** tool_2 extract (P3): keep steps up to and including `step`. r11_2 + r13 -> r14 */
export function extractPrefix(steps, step) {
  const i = STEPS.indexOf(step);
  if (i < 0) throw new Error(`unknown step ${step}`);
  return Object.fromEntries(STEPS.slice(0, i + 1).filter((s) => s in steps).map((s) => [s, steps[s]]));
}

export function stepsKey(steps) {
  return JSON.stringify(STEPS.map((s) => steps[s] ?? null));
}
