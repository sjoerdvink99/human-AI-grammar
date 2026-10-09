// One function per model transformation in design.json.
// Each step receives ONLY the representations of the state that precedes it in the design.
import { callModel } from './model.mjs';

// ---------- shared schema pieces ----------
const str = { type: 'string' };
const strArr = { type: 'array', items: str };
const severity = { type: 'string', enum: ['low', 'medium', 'high'] };
const bbox = {
  type: 'object',
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
  required: ['x', 'y', 'w', 'h'],
};
const listOf = (item) => ({ type: 'object', properties: { items: { type: 'array', items: item } }, required: ['items'] });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });

const SYSTEM = {
  model_1:
    'You are model_1, a meticulous UI analyst. You look at a screenshot of a user interface and describe its structure ' +
    'objectively (what is there, where, and what it is for). You do not critique. Coordinates are percentages (0-100) of the ' +
    'image width (x, w) and height (y, h), measured from the top-left corner. Respond only with the requested JSON.',
  model_2:
    'You are model_2, an experienced UX design critic. You judge a user interface against explicit design guidelines in ' +
    'the context of a specific user task. Be concrete, cite visible evidence, and avoid generic advice. Respond only with the requested JSON.',
};

const J = (x) => JSON.stringify(x, null, 2);
const ctxHeader = (s) => `USER TASK (what the end user is trying to accomplish with this UI):\n${s.task}\n`;

// ---------- validation helpers (constraints enforced where representations are produced) ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) ? +v : lo));
export function normBox(b) {
  const x = clamp(b?.x, 0, 100), y = clamp(b?.y, 0, 100);
  return { x, y, w: clamp(b?.w, 1, 100 - x || 1), h: clamp(b?.h, 1, 100 - y || 1) };
}
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
function uniqueIds(items, prefix) {
  const seen = new Set();
  return items.map((it, i) => {
    let id = nonEmpty(it.id) ? it.id.trim() : `${prefix}${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    return { ...it, id };
  });
}
const sev = (s) => (['low', 'medium', 'high'].includes(s) ? s : 'medium');
function requireItems(out) {
  if (!out || !Array.isArray(out.items)) throw new Error('Model output missing "items" array');
  return out.items;
}

// ---------- 1. [model_1 extract] screenshot + task + default_guidelines -> sections_1 ----------
const SECTION = obj({ id: str, name: str, description: str, bbox });
export async function extractSections({ screenshot, task, default_guidelines }) {
  const out = await callModel({
    role: 'model_1', system: SYSTEM.model_1, imagePath: screenshot.path, schema: listOf(SECTION),
    prompt: `${ctxHeader({ task })}
DEFAULT GUIDELINES that the screen will later be reviewed against (use them only to decide what granularity of sections is useful):
${J(default_guidelines.map(({ id, title }) => ({ id, title })))}

Segment the screenshot into its major SECTIONS (e.g. header, navigation, sidebar, main content area, form, footer, dialog).
Aim for 3-8 non-overlapping sections that together cover the meaningful parts of the screen.
For each give id ("s1", "s2", ...), a short name, a one-sentence description of its content, and a bbox.`,
    mock: () => ({ items: [
      { id: 's1', name: 'Header', description: 'Top bar with logo and navigation.', bbox: { x: 0, y: 0, w: 100, h: 12 } },
      { id: 's2', name: 'Main content', description: 'Primary content area.', bbox: { x: 0, y: 12, w: 100, h: 78 } },
      { id: 's3', name: 'Footer', description: 'Footer links.', bbox: { x: 0, y: 90, w: 100, h: 10 } },
    ] }),
  });
  return uniqueIds(requireItems(out).filter((s) => nonEmpty(s.name)), 's')
    .map((s) => ({ id: s.id, name: s.name.trim(), description: s.description || '', bbox: normBox(s.bbox) }));
}

// ---------- 3. [model_1 extract] screenshot + task + sections_2 -> components_1 ----------
const COMPONENT = obj({ id: str, section_id: str, name: str, type: str, description: str, bbox });
export async function extractComponents({ screenshot, task, sections }) {
  if (!sections?.length) throw new Error('At least one section is required');
  const out = await callModel({
    role: 'model_1', system: SYSTEM.model_1, imagePath: screenshot.path, schema: listOf(COMPONENT),
    prompt: `${ctxHeader({ task })}
SECTIONS of the screen (reviewed by the designer; treat them as authoritative):
${J(sections)}

For EACH section, list the individual UI COMPONENTS visible inside it (buttons, inputs, labels, images, icons, cards, lists, tabs, links, ...).
Group trivially repeated items (e.g. "list of 10 product cards") into one component. Typically 2-8 components per section.
Each component: id ("c1", "c2", ...), section_id (one of the section ids above), name, type (e.g. button, text input, image, heading, link, icon, card, list, menu), a one-sentence description including any visible text, and a bbox.`,
    mock: () => ({ items: sections.flatMap((s, i) => [
      { id: `c${i * 2 + 1}`, section_id: s.id, name: `${s.name} title`, type: 'heading', description: 'A heading.', bbox: s.bbox },
      { id: `c${i * 2 + 2}`, section_id: s.id, name: `${s.name} button`, type: 'button', description: 'A button labelled "Go".', bbox: s.bbox },
    ]) }),
  });
  const sectionIds = new Set(sections.map((s) => s.id));
  return uniqueIds(requireItems(out).filter((c) => nonEmpty(c.name)), 'c').map((c) => ({
    id: c.id, section_id: sectionIds.has(c.section_id) ? c.section_id : sections[0].id,
    name: c.name.trim(), type: c.type || 'other', description: c.description || '', bbox: normBox(c.bbox),
  }));
}

// ---------- 5. [model_1 generate]~ screenshot + task + sections_2 + components_2 -> component_analyses_1 ----------
const COMPONENT_ANALYSIS = obj({ component_id: str, function: str, task_relevance: severity, observations: str });
export async function generateComponentAnalyses({ screenshot, task, sections, components }) {
  if (!components?.length) throw new Error('At least one component is required');
  const out = await callModel({
    role: 'model_1', system: SYSTEM.model_1, imagePath: screenshot.path, schema: listOf(COMPONENT_ANALYSIS),
    prompt: `${ctxHeader({ task })}
SECTIONS:
${J(sections)}
COMPONENTS:
${J(components)}

Write an ANALYSIS for EVERY component above (one item per component_id):
- function: what the component does / lets the user do, in the context of the task
- task_relevance: how important it is for the user task (low | medium | high)
- observations: objective visual and interaction properties you can see (label text, size, color, contrast, position, state, grouping). Do not judge yet.`,
    mock: () => ({ items: components.map((c) => ({ component_id: c.id, function: `Lets the user use ${c.name}.`, task_relevance: 'medium', observations: 'Small, grey text.' })) }),
  });
  const byId = new Map(components.map((c) => [c.id, c]));
  const got = new Map(requireItems(out).filter((a) => byId.has(a.component_id)).map((a) => [a.component_id, a]));
  // Every component gets an analysis; self-contained because components_2 leaves the state after the next step.
  return components.map((c) => {
    const a = got.get(c.id) || {};
    return {
      component_id: c.id, component_name: c.name, section_id: c.section_id, type: c.type, bbox: c.bbox,
      function: a.function || '', task_relevance: sev(a.task_relevance), observations: a.observations || '',
    };
  });
}

// ---------- 7. [model_1 compose]~ screenshot + task + sections_2 + components_2 + component_analyses_2 -> section_analyses_1 ----------
const SECTION_ANALYSIS = obj({ section_id: str, purpose: str, summary: str, layout_notes: str });
export async function composeSectionAnalyses({ screenshot, task, sections, components, component_analyses }) {
  const out = await callModel({
    role: 'model_1', system: SYSTEM.model_1, imagePath: screenshot.path, schema: listOf(SECTION_ANALYSIS),
    prompt: `${ctxHeader({ task })}
SECTIONS:
${J(sections)}
COMPONENTS:
${J(components)}
COMPONENT ANALYSES (reviewed by the designer):
${J(component_analyses)}

COMPOSE one ANALYSIS per section by synthesising the analyses of the components it contains:
- purpose: the role this section plays for the user task
- summary: how its components work together (2-4 sentences)
- layout_notes: arrangement, grouping, alignment, visual weight and flow within the section`,
    mock: () => ({ items: sections.map((s) => ({ section_id: s.id, purpose: `Supports the task via ${s.name}.`, summary: 'Components work together.', layout_notes: 'Left aligned.' })) }),
  });
  const got = new Map(requireItems(out).map((a) => [a.section_id, a]));
  return sections.map((s) => {
    const a = got.get(s.id) || {};
    return {
      section_id: s.id, section_name: s.name, bbox: s.bbox,
      component_ids: components.filter((c) => c.section_id === s.id).map((c) => c.id),
      purpose: a.purpose || '', summary: a.summary || '', layout_notes: a.layout_notes || '',
    };
  });
}

// ---------- shared analysis context for model_2 ----------
const analysisCtx = ({ task, component_analyses, section_analyses }) => `${ctxHeader({ task })}
SECTION ANALYSES:
${J(section_analyses)}
COMPONENT ANALYSES:
${J(component_analyses)}
`;

// ---------- 10. [model_2 compose]~ ... + default_guidelines_1 + priorities_1 -> guidelines_1 ----------
const GUIDELINE = obj({ id: str, title: str, description: str, rationale: str, priority: severity, derived_from: strArr });
function cleanGuidelines(items, defaults) {
  const defaultIds = new Set((defaults || []).map((d) => d.id));
  return uniqueIds(items.filter((g) => nonEmpty(g.title) && nonEmpty(g.description)), 'g').map((g) => ({
    id: g.id, title: g.title.trim(), description: g.description.trim(), rationale: g.rationale || '',
    priority: sev(g.priority), derived_from: (g.derived_from || []).filter((d) => !defaults || defaultIds.has(d) || /^dg\d+$/.test(d)),
  }));
}
export async function composeGuidelines({ screenshot, task, component_analyses, section_analyses, default_guidelines, priorities }) {
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(GUIDELINE),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
DEFAULT GUIDELINES:
${J(default_guidelines)}
DESIGNER PRIORITIES (follow these closely; they decide what matters most):
${priorities || '(none given)'}

COMPOSE a set of 5-10 evaluation GUIDELINES tailored to this specific interface and task.
Adapt, merge, specialise or drop default guidelines, and add new ones where the priorities or the task demand it.
Each guideline: id ("g1", ...), title, a concrete checkable description phrased for this UI, rationale (why it matters for this task / priorities),
priority (low|medium|high) and derived_from (ids of default guidelines it builds on, may be empty).`,
    mock: () => ({ items: default_guidelines.slice(0, 5).map((d, i) => ({ id: `g${i + 1}`, title: d.title, description: d.description, rationale: 'Matters for the task.', priority: 'high', derived_from: [d.id] })) }),
  });
  return cleanGuidelines(requireItems(out), default_guidelines);
}

// ---------- 12. [model_2 modify]~ ... + guidelines_1 + guideline_notes_1 -> guidelines_1 (loop) ----------
export async function modifyGuidelines({ screenshot, task, component_analyses, section_analyses, guidelines, guideline_notes }) {
  if (!nonEmpty(guideline_notes)) throw new Error('Write a note describing how to change the guidelines');
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(GUIDELINE),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
CURRENT GUIDELINES:
${J(guidelines)}
DESIGNER NOTES ON THE GUIDELINES:
${guideline_notes}

MODIFY the guidelines according to the designer's notes. Keep guidelines the notes do not concern unchanged (same id and text).
Return the complete revised list.`,
    mock: () => ({ items: [...guidelines.map((g) => ({ ...g })), { id: `g${guidelines.length + 1}`, title: 'Added from notes', description: guideline_notes, rationale: 'Requested by designer.', priority: 'medium', derived_from: [] }] }),
  });
  return cleanGuidelines(requireItems(out), null);
}

// ---------- 13. [model_2 evaluate]~ ... + guidelines_1 -> section_gaps_1 ----------
const GAP = obj({ id: str, target_id: str, guideline_id: str, title: str, description: str, evidence: str, severity });
export async function evaluateSectionGaps({ screenshot, task, component_analyses, section_analyses, guidelines }) {
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(GAP),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
GUIDELINES:
${J(guidelines)}

EVALUATE each SECTION against the guidelines and list the GAPS: places where a section falls short of a guideline.
Only report real, visible problems (it is fine to report none for a section). Each gap: id ("sg1", ...), target_id (the section_id),
guideline_id, a short title, description of the shortfall, evidence (what exactly in the screenshot shows it), severity (low|medium|high).`,
    mock: () => ({ items: section_analyses.map((s, i) => ({ id: `sg${i + 1}`, target_id: s.section_id, guideline_id: guidelines[0]?.id || '', title: `${s.section_name} lacks hierarchy`, description: 'Weak hierarchy.', evidence: 'All text same size.', severity: 'medium' })) }),
  });
  const secs = new Map(section_analyses.map((s) => [s.section_id, s]));
  const gIds = new Set(guidelines.map((g) => g.id));
  return uniqueIds(requireItems(out).filter((g) => secs.has(g.target_id) && nonEmpty(g.title)), 'sg').map((g) => ({
    id: g.id, section_id: g.target_id, section_name: secs.get(g.target_id).section_name,
    guideline_id: gIds.has(g.guideline_id) ? g.guideline_id : '', title: g.title, description: g.description || '',
    evidence: g.evidence || '', severity: sev(g.severity),
  }));
}

// ---------- 15. [model_2 evaluate]~ ... + section_gaps_2 -> component_gaps_1 ----------
const COMPONENT_GAP = { ...GAP, properties: { ...GAP.properties, related_section_gap_ids: strArr }, required: [...GAP.required, 'related_section_gap_ids'] };
export async function evaluateComponentGaps({ screenshot, task, component_analyses, section_analyses, guidelines, section_gaps }) {
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(COMPONENT_GAP),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
GUIDELINES:
${J(guidelines)}
SECTION-LEVEL GAPS (reviewed by the designer):
${J(section_gaps)}

EVALUATE individual COMPONENTS against the guidelines and list component-level GAPS. Drill into the section gaps
(which components cause them?) and add component problems not visible at section level. Each gap: id ("cg1", ...),
target_id (the component_id), guideline_id, title, description, evidence, severity (low|medium|high), related_section_gap_ids.`,
    mock: () => ({ items: component_analyses.slice(0, 3).map((c, i) => ({ id: `cg${i + 1}`, target_id: c.component_id, guideline_id: guidelines[0]?.id || '', title: `${c.component_name} has low contrast`, description: 'Low contrast.', evidence: 'Grey on white.', severity: 'high', related_section_gap_ids: section_gaps.slice(0, 1).map((g) => g.id) })) }),
  });
  const comps = new Map(component_analyses.map((c) => [c.component_id, c]));
  const gIds = new Set(guidelines.map((g) => g.id));
  const sgIds = new Set(section_gaps.map((g) => g.id));
  return uniqueIds(requireItems(out).filter((g) => comps.has(g.target_id) && nonEmpty(g.title)), 'cg').map((g) => ({
    id: g.id, component_id: g.target_id, component_name: comps.get(g.target_id).component_name,
    section_id: comps.get(g.target_id).section_id, guideline_id: gIds.has(g.guideline_id) ? g.guideline_id : '',
    title: g.title, description: g.description || '', evidence: g.evidence || '', severity: sev(g.severity),
    related_section_gap_ids: (g.related_section_gap_ids || []).filter((id) => sgIds.has(id)),
  }));
}

// ---------- 17. [model_2 compose]~ ... + component_gaps_2 -> root_causes_1 ----------
const ROOT_CAUSE = obj({ id: str, title: str, explanation: str, gap_ids: strArr });
export async function composeRootCauses({ screenshot, task, component_analyses, section_analyses, guidelines, section_gaps, component_gaps }) {
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(ROOT_CAUSE),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
GUIDELINES:
${J(guidelines)}
SECTION GAPS:
${J(section_gaps)}
COMPONENT GAPS:
${J(component_gaps)}

COMPOSE the underlying ROOT CAUSES that explain these gaps. Several gaps often share one cause (e.g. "no consistent type scale",
"primary action not distinguished"). Each root cause: id ("rc1", ...), title, explanation (why it produces the gaps), gap_ids
(ids of the section and component gaps it explains). Every gap should be covered by at least one root cause.`,
    mock: () => ({ items: [{ id: 'rc1', title: 'No consistent visual hierarchy', explanation: 'Styles are applied ad hoc.', gap_ids: [...section_gaps, ...component_gaps].map((g) => g.id) }] }),
  });
  const allGapIds = new Set([...section_gaps, ...component_gaps].map((g) => g.id));
  return uniqueIds(requireItems(out).filter((r) => nonEmpty(r.title)), 'rc').map((r) => ({
    id: r.id, title: r.title, explanation: r.explanation || '', gap_ids: (r.gap_ids || []).filter((id) => allGapIds.has(id)),
  }));
}

// ---------- 18. [model_2 generate]~ ... + root_causes_1 -> critiques_1 ----------
const CRITIQUE = obj({ id: str, title: str, location: str, problem: str, guideline: str, severity, suggestion: str });
export async function generateCritiques({ screenshot, task, component_analyses, section_analyses, guidelines, section_gaps, component_gaps, root_causes }) {
  const out = await callModel({
    role: 'model_2', system: SYSTEM.model_2, imagePath: screenshot.path, schema: listOf(CRITIQUE),
    prompt: `${analysisCtx({ task, component_analyses, section_analyses })}
GUIDELINES:
${J(guidelines)}
SECTION GAPS:
${J(section_gaps)}
COMPONENT GAPS:
${J(component_gaps)}
ROOT CAUSES:
${J(root_causes)}

GENERATE the final design CRITIQUES for the designer: 4-12 actionable critiques, ordered from most to least important.
Each critique must stand on its own (the reader will not see the gaps or analyses): id ("k1", ...), title, location (section and
component name in words), problem (what is wrong and why it hurts the user task, citing evidence), guideline (title of the guideline violated),
severity (low|medium|high), suggestion (a concrete design change that addresses the root cause, not just the symptom).`,
    mock: () => ({ items: root_causes.map((r, i) => ({ id: `k${i + 1}`, title: r.title, location: 'Main content', problem: r.explanation, guideline: guidelines[0]?.title || '', severity: 'high', suggestion: 'Define a type scale and apply it.' })) }),
  });
  return uniqueIds(requireItems(out).filter((c) => nonEmpty(c.title) && nonEmpty(c.problem)), 'k').map((c) => ({
    id: c.id, title: c.title, location: c.location || '', problem: c.problem, guideline: c.guideline || '',
    severity: sev(c.severity), suggestion: c.suggestion || '',
  }));
}

export const STEPS = {
  extractSections, extractComponents, generateComponentAnalyses, composeSectionAnalyses,
  composeGuidelines, modifyGuidelines, evaluateSectionGaps, evaluateComponentGaps, composeRootCauses, generateCritiques,
};
