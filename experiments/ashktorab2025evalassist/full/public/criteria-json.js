// [tool translate]: direct_criteria / pairwise_criteria -> *_criteria_json (consumed by toolkit/systemx_eval.py)
export const CRITERIA_SCHEMA_VERSION = 1;

export function criteriaToJson(mode, criteria, context = {}, evaluator = 'haiku') {
  const base = {
    schema_version: CRITERIA_SCHEMA_VERSION,
    type: mode,
    name: String(criteria.name || '').trim(),
    description: String(criteria.description || '').trim(),
    context_fields: Object.keys(context).filter((k) => k.trim()),
    evaluator,
  };
  if (mode === 'direct') {
    base.options = (criteria.options || [])
      .filter((o) => String(o.name || '').trim())
      .map((o) => ({ name: o.name.trim(), description: String(o.description || '').trim() }));
  }
  return base;
}
