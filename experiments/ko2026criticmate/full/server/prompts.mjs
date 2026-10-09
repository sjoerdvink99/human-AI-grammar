// One prompt per model operation, built only from the representations in the step's preceding state.

const j = (v) => JSON.stringify(v, null, 2);
const strip = (items, keys) => items.map((it) => Object.fromEntries(keys.filter((k) => k in it).map((k) => [k, it[k]])));

// 1. [model_1 extract] screenshot + task -> sections
export function extractSectionsPrompt({ task }) {
  return `Task the screen supports: "${task}"

PERCEPTION, step 1. Split this mobile UI screenshot into its major sections, such as a header or app bar, a content block, a form, a list, a footer or action bar, or a tab bar.
- Cover the whole screen from top to bottom, without overlapping sections.
- For each section give: a short id (s1, s2, …), a name, a one-sentence description of what it visibly contains, and a bbox in percent of the image (x, y, w, h).`;
}

// 3. [model_1 extract] screenshot + task + sections -> components
export function extractComponentsPrompt({ task, sections }) {
  return `Task the screen supports: "${task}"

Sections, already verified by the designer (use these ids exactly):
${j(strip(sections, ['id', 'name', 'description', 'bbox']))}

PERCEPTION, step 2. Within each section, identify the individual UI components, such as buttons, text labels, input fields, images, icons, list items, links, and toggles.
- Give each component a short id (c1, c2, …), the section_id it belongs to, a descriptive name that includes its visible label, a type, and a bbox in percent of the image.
- Include only components that are actually visible.`;
}

// 5. [model_1 generate]~ screenshot + task + sections + components -> component_analyses
export function generateComponentAnalysesPrompt({ task, sections, components }) {
  return `Task the screen supports: "${task}"

Sections:
${j(strip(sections, ['id', 'name', 'description']))}

Components, already verified by the designer:
${j(strip(components, ['id', 'section_id', 'name', 'type', 'bbox']))}

PERCEPTION, step 3. For EVERY component, write:
- visual: its visual characteristics (size, color, contrast, typography, position, visual weight, spacing, and how it looks relative to its neighbours);
- functional: what it does or communicates, what interaction it affords, and how it relates to the task.
Use the component ids exactly. Describe; do not judge usability yet.`;
}

// 7. [model_1 compose]~ screenshot + task + sections + components + component_analyses -> section_analyses
export function composeSectionAnalysesPrompt({ task, sections, components, component_analyses }) {
  return `Task the screen supports: "${task}"

Sections:
${j(strip(sections, ['id', 'name', 'description']))}

Components:
${j(strip(components, ['id', 'section_id', 'name', 'type']))}

Component analyses, already verified by the designer:
${j(strip(component_analyses, ['component_id', 'component_name', 'section_id', 'visual', 'functional']))}

COMPREHENSION. Combine the component analyses into one analysis for each section:
- role: the section's role on the screen and in the user's task, in one sentence;
- summary: how its components work together, both visually and functionally, and where the section sits in the flow of the task.
Use the section ids exactly.`;
}

// 10. [model_2 compose]~ screenshot + task + analyses + default_guidelines + priorities -> guidelines
export function composeGuidelinesPrompt({ task, component_analyses, section_analyses, default_guidelines, priorities }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role', 'summary']))}

Component analyses:
${j(strip(component_analyses, ['component_id', 'component_name', 'section_id', 'visual', 'functional']))}

Default usability heuristics:
${j(default_guidelines)}

The designer's evaluation priorities:
"""${priorities}"""

PROJECTION, step 1. Combine the default heuristics with the designer's priorities into a set of concrete evaluation guidelines for THIS screen and task.
- Keep the default heuristics that are relevant, rewritten so they are specific to this screen. Keep their ids (H1…H10) and set source "default".
- Add new guidelines for the designer's priorities (ids P1, P2, …, source "priority"). Where a priority sharpens a default heuristic, keep the H id and set source "both".
- Each description should be one or two sentences that can be checked against the screen.`;
}

// 12. [model_2 modify]~ guidelines + guideline_notes (+ rest of state) -> guidelines (loop)
export function reviseGuidelinesPrompt({ task, section_analyses, guidelines, guideline_notes }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role']))}

Current evaluation guidelines:
${j(guidelines)}

The designer's revision notes:
"""${guideline_notes}"""

Revise the guidelines according to the designer's notes. Add, remove, merge, or rewrite guidelines as the notes request, and leave everything else unchanged. Keep existing ids for guidelines that remain; give new ones the next free P id.`;
}

// 13. [model_2 evaluate]~ -> section_gaps
export function evaluateSectionsPrompt({ task, component_analyses, section_analyses, guidelines }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role', 'summary']))}

Component analyses (for context):
${j(strip(component_analyses, ['component_id', 'component_name', 'section_id', 'visual', 'functional']))}

Evaluation guidelines:
${j(strip(guidelines, ['id', 'title', 'description']))}

PROJECTION, step 2. Evaluate the screen at the SECTION level: find usability gaps in how each section supports the task. Look at structure, grouping, ordering, hierarchy, and flow between sections.
- One entry per distinct problem, with the section_id, the guideline_ids it violates (ids from the list above), a specific description of the problem, and a severity (low, medium, or high).
- Report only real problems that you can see in the screenshot or the analyses.`;
}

// 15. [model_2 evaluate]~ -> component_gaps
export function evaluateComponentsPrompt({ task, component_analyses, section_analyses, guidelines, section_gaps }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role']))}

Component analyses:
${j(strip(component_analyses, ['component_id', 'component_name', 'section_id', 'visual', 'functional']))}

Evaluation guidelines:
${j(strip(guidelines, ['id', 'title', 'description']))}

Section-level gaps, already reviewed by the designer (do not repeat them):
${j(section_gaps)}

PROJECTION, step 3. Evaluate the screen at the COMPONENT level: find usability gaps in individual components, such as labels, affordances, contrast, touch-target size, feedback, and states.
- One entry per distinct problem, with the component_id, the guideline_ids it violates, a specific description of the problem, and a severity (low, medium, or high).
- Report only real problems that you can see in the screenshot or the analyses.`;
}

// 17. [model_2 compose]~ -> root_causes
export function composeRootCausesPrompt({ task, section_analyses, guidelines, section_gaps, component_gaps }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role']))}

Guidelines:
${j(strip(guidelines, ['id', 'title']))}

Section-level gaps:
${j(section_gaps)}

Component-level gaps:
${j(component_gaps)}

PROJECTION, step 4. Group related gaps by their underlying root cause, for example "the primary action lacks visual emphasis" or "the form gives no input guidance".
- Each root cause has a one-sentence cause and the gap_ids it explains (use the ids exactly: sg…, cg…).
- Every gap should belong to exactly one root cause. A gap may form its own group.`;
}

// 18. [model_2 generate]~ -> critiques
export function generateCritiquesPrompt({ task, component_analyses, section_analyses, guidelines, section_gaps, component_gaps, root_causes }) {
  return `Task the screen supports: "${task}"

Section analyses:
${j(strip(section_analyses, ['section_id', 'section_name', 'role']))}

Component analyses:
${j(strip(component_analyses, ['component_id', 'component_name', 'section_id', 'visual']))}

Guidelines:
${j(strip(guidelines, ['id', 'title']))}

Section-level gaps:
${j(section_gaps)}

Component-level gaps:
${j(component_gaps)}

Root causes:
${j(root_causes)}

PROJECTION, final step. Write the final structured critique: one critique per root cause.
- root_cause_id: the root cause it addresses.
- title: a short issue title.
- problem: a clear explanation of the usability problem and why it hurts the task, citing the concrete gaps.
- affected: the names of the affected sections and components.
- guideline_ids: the guidelines it violates.
- severity: low, medium, or high.
- fix: a concrete, implementable design fix (what to change, and how).`;
}
