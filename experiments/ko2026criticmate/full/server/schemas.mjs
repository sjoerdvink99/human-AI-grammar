// Output schemas (for structured model output) and validators (enforced where each representation is produced).

const str = { type: 'string' };
const bbox = {
  type: 'object',
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
  required: ['x', 'y', 'w', 'h'],
};
const arr = (key, item) => ({ type: 'object', properties: { [key]: { type: 'array', items: item } }, required: [key] });
export const SEVERITIES = ['low', 'medium', 'high'];
export const COMPONENT_TYPES = ['button', 'text', 'input', 'image', 'icon', 'list', 'list_item', 'navigation', 'tab', 'toggle', 'card', 'link', 'other'];

export const SCHEMAS = {
  sections: arr('sections', {
    type: 'object',
    properties: { id: str, name: str, description: str, bbox },
    required: ['id', 'name', 'description', 'bbox'],
  }),
  components: arr('components', {
    type: 'object',
    properties: { id: str, section_id: str, name: str, type: { type: 'string', enum: COMPONENT_TYPES }, bbox },
    required: ['id', 'section_id', 'name', 'type', 'bbox'],
  }),
  component_analyses: arr('component_analyses', {
    type: 'object',
    properties: { component_id: str, visual: str, functional: str },
    required: ['component_id', 'visual', 'functional'],
  }),
  section_analyses: arr('section_analyses', {
    type: 'object',
    properties: { section_id: str, role: str, summary: str },
    required: ['section_id', 'role', 'summary'],
  }),
  guidelines: arr('guidelines', {
    type: 'object',
    properties: { id: str, title: str, description: str, source: { type: 'string', enum: ['default', 'priority', 'both'] } },
    required: ['id', 'title', 'description', 'source'],
  }),
  section_gaps: arr('section_gaps', {
    type: 'object',
    properties: { section_id: str, guideline_ids: { type: 'array', items: str }, problem: str, severity: { type: 'string', enum: SEVERITIES } },
    required: ['section_id', 'guideline_ids', 'problem', 'severity'],
  }),
  component_gaps: arr('component_gaps', {
    type: 'object',
    properties: { component_id: str, guideline_ids: { type: 'array', items: str }, problem: str, severity: { type: 'string', enum: SEVERITIES } },
    required: ['component_id', 'guideline_ids', 'problem', 'severity'],
  }),
  root_causes: arr('root_causes', {
    type: 'object',
    properties: { cause: str, gap_ids: { type: 'array', items: str } },
    required: ['cause', 'gap_ids'],
  }),
  critiques: arr('critiques', {
    type: 'object',
    properties: {
      root_cause_id: str, title: str, problem: str, affected: { type: 'array', items: str },
      guideline_ids: { type: 'array', items: str }, severity: { type: 'string', enum: SEVERITIES }, fix: str,
    },
    required: ['root_cause_id', 'title', 'problem', 'affected', 'guideline_ids', 'severity', 'fix'],
  }),
};

// ---------- validators ----------

const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
const clamp = (n) => Math.max(0, Math.min(100, Number.isFinite(+n) ? +n : 0));

export function normBbox(b) {
  if (!b || typeof b !== 'object') return { x: 0, y: 0, w: 0, h: 0 };
  // Accept 0-1 fractions as well as percentages
  let { x, y, w, h } = b;
  if ([x, y, w, h].every((v) => typeof v === 'number' && v >= 0 && v <= 1) && (w > 0 || h > 0)) {
    x *= 100; y *= 100; w *= 100; h *= 100;
  }
  x = clamp(x); y = clamp(y);
  return { x, y, w: Math.min(clamp(w), 100 - x), h: Math.min(clamp(h), 100 - y) };
}

function finish(kind, items, warnings) {
  if (items.length === 0) throw new Error(`model produced no valid ${kind}${warnings.length ? ': ' + warnings.join('; ') : ''}`);
  return { items, warnings };
}

function uniqueIds(items, prefix) {
  const seen = new Set();
  items.forEach((it, i) => {
    let id = nonEmpty(it.id) ? it.id.trim() : `${prefix}${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    it.id = id;
  });
  return items;
}

export function validateSections(out) {
  const warnings = [];
  const items = (out?.sections || []).filter((s) => {
    if (!nonEmpty(s?.name)) { warnings.push('dropped a section with no name'); return false; }
    return true;
  }).map((s) => ({ id: s.id, name: s.name.trim(), description: String(s.description || '').trim(), bbox: normBbox(s.bbox) }));
  return finish('sections', uniqueIds(items, 's'), warnings);
}

export function validateComponents(out, sections) {
  const warnings = [];
  const sids = new Set(sections.map((s) => s.id));
  const items = (out?.components || []).filter((c) => {
    if (!nonEmpty(c?.name)) { warnings.push('dropped a component with no name'); return false; }
    if (!sids.has(c.section_id)) { warnings.push(`dropped component "${c.name}": unknown section ${c.section_id}`); return false; }
    return true;
  }).map((c) => ({
    id: c.id, section_id: c.section_id, name: c.name.trim(),
    type: COMPONENT_TYPES.includes(c.type) ? c.type : 'other', bbox: normBbox(c.bbox),
  }));
  return finish('components', uniqueIds(items, 'c'), warnings);
}

export function validateComponentAnalyses(out, components) {
  const warnings = [];
  const byId = new Map(components.map((c) => [c.id, c]));
  const seen = new Set();
  const items = [];
  for (const a of out?.component_analyses || []) {
    const c = byId.get(a?.component_id);
    if (!c) { warnings.push(`dropped analysis for unknown component ${a?.component_id}`); continue; }
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    items.push({ component_id: c.id, component_name: c.name, section_id: c.section_id, visual: String(a.visual || '').trim(), functional: String(a.functional || '').trim() });
  }
  for (const c of components) if (!seen.has(c.id)) warnings.push(`no analysis for component "${c.name}"`);
  return finish('component analyses', items, warnings);
}

export function validateSectionAnalyses(out, sectionIds, sectionNames = {}) {
  const warnings = [];
  const ids = new Set(sectionIds);
  const seen = new Set();
  const items = [];
  for (const a of out?.section_analyses || []) {
    if (!ids.has(a?.section_id)) { warnings.push(`dropped analysis for unknown section ${a?.section_id}`); continue; }
    if (seen.has(a.section_id)) continue;
    seen.add(a.section_id);
    items.push({ section_id: a.section_id, section_name: sectionNames[a.section_id] || a.section_id, role: String(a.role || '').trim(), summary: String(a.summary || '').trim() });
  }
  return finish('section analyses', items, warnings);
}

export function validateGuidelines(out) {
  const warnings = [];
  const items = (out?.guidelines || []).filter((g) => nonEmpty(g?.title) && nonEmpty(g?.description))
    .map((g) => ({ id: g.id, title: g.title.trim(), description: g.description.trim(), source: ['default', 'priority', 'both'].includes(g.source) ? g.source : 'default' }));
  return finish('guidelines', uniqueIds(items, 'g'), warnings);
}

function validateGaps(list, targetKey, targetIds, guidelineIds, prefix) {
  const warnings = [];
  const tids = new Set(targetIds);
  const gids = new Set(guidelineIds);
  const items = [];
  for (const g of list || []) {
    if (!tids.has(g?.[targetKey])) { warnings.push(`dropped gap for unknown ${targetKey} ${g?.[targetKey]}`); continue; }
    if (!nonEmpty(g.problem)) continue;
    const guideline_ids = (g.guideline_ids || []).filter((id) => gids.has(id));
    if (guideline_ids.length === 0) { warnings.push(`dropped gap "${g.problem.slice(0, 40)}…": cites no known guideline`); continue; }
    items.push({ id: `${prefix}${items.length + 1}`, [targetKey]: g[targetKey], guideline_ids, problem: g.problem.trim(), severity: SEVERITIES.includes(g.severity) ? g.severity : 'medium' });
  }
  return { items, warnings };
}

export function validateSectionGaps(out, sectionIds, guidelineIds) {
  const r = validateGaps(out?.section_gaps, 'section_id', sectionIds, guidelineIds, 'sg');
  return r; // an empty list is a valid outcome (no problems found)
}

export function validateComponentGaps(out, componentIds, guidelineIds) {
  return validateGaps(out?.component_gaps, 'component_id', componentIds, guidelineIds, 'cg');
}

export function validateRootCauses(out, gapIds) {
  const warnings = [];
  const ids = new Set(gapIds);
  const items = [];
  for (const r of out?.root_causes || []) {
    const gap_ids = (r?.gap_ids || []).filter((id) => ids.has(id));
    if (!nonEmpty(r?.cause) || gap_ids.length === 0) { warnings.push('dropped a root cause with no valid gaps'); continue; }
    items.push({ id: `rc${items.length + 1}`, cause: r.cause.trim(), gap_ids });
  }
  const covered = new Set(items.flatMap((r) => r.gap_ids));
  const missing = gapIds.filter((id) => !covered.has(id));
  if (missing.length) warnings.push(`gaps not grouped under any root cause: ${missing.join(', ')}`);
  return finish('root causes', items, warnings);
}

export function validateCritiques(out, rootCauses, guidelines) {
  const warnings = [];
  const rcById = new Map(rootCauses.map((r) => [r.id, r]));
  const gById = new Map(guidelines.map((g) => [g.id, g]));
  const items = [];
  for (const c of out?.critiques || []) {
    if (!nonEmpty(c?.problem) || !nonEmpty(c?.fix)) { warnings.push('dropped a critique without a problem or fix'); continue; }
    const rc = rcById.get(c.root_cause_id);
    if (!rc) warnings.push(`critique "${c.title}" cites unknown root cause ${c.root_cause_id}`);
    items.push({
      id: `cr${items.length + 1}`, title: String(c.title || '').trim() || 'Untitled issue', problem: c.problem.trim(),
      root_cause: rc ? rc.cause : '', affected: (c.affected || []).map(String),
      guidelines: (c.guideline_ids || []).filter((id) => gById.has(id)).map((id) => gById.get(id).title),
      severity: SEVERITIES.includes(c.severity) ? c.severity : 'medium', fix: c.fix.trim(),
    });
  }
  return finish('critiques', items, warnings);
}
