// `[tool_1 compose]` steps that build `instruction record` prompts (r6, r9, r13, r27, r34, r39, r44, r48).
// One prompt per model operation, built only from the representations in the preceding state.
import type { ModelPrompt } from './model';
import type { GraphContextNode, WidgetSpec } from '../src/lib/types';

const DATA_NOTE = `Data files are served at relative URLs "data/<file>" (from the vega-datasets collection, e.g. data/cars.json, data/movies.json, data/seattle-weather.csv, data/stocks.csv, data/barley.json, data/penguins.json, data/gapminder.json, data/weather.csv).Keep the chart's existing data source unless the instruction explicitly asks for different data.`;

const VL_EXPERT = `You are an expert in Vega-Lite v5. You write valid, complete Vega-Lite JSON specifications.
${DATA_NOTE}
Rules: output strictly valid JSON (no comments, no trailing commas). Always include "$schema": "https://vega.github.io/schema/vega-lite/v5.json".`;

const SPEC_ONLY = `Respond with ONLY the complete Vega-Lite spec as a single JSON object inside a \`\`\`json code block. No explanation.`;

function graphContext(nodes: GraphContextNode[] | undefined): string {
  if (!nodes?.length) return '(no history)';
  return nodes
    .map((n) => `- ${n.id} "${n.label}"${n.parents.length ? ` (from ${n.parents.join(', ')})` : ''}${n.instruction ? `: ${n.instruction}` : ''}`)
    .join('\n');
}

/** r6 / r44 / r48 → [model modify]~ (P2, P13, P14) */
export function modifyPrompt(code: string, instruction: string): ModelPrompt {
  return {
    system: `${VL_EXPERT}\nYou modify an existing chart according to the user's instruction, changing only what the instruction requires.`,
    user: `Current chart (Vega-Lite):\n\`\`\`json\n${code}\n\`\`\`\n\nInstruction: ${instruction}\n\n${SPEC_ONLY}`,
  };
}

/** r9 → [model generate]~ r10* (P3) */
export function suggestPrompt(code: string, instruction: string): ModelPrompt {
  return {
    system: `You help people phrase instructions for editing Vega-Lite charts. You propose clearer, more specific, or alternative instructions.`,
    user: `Chart (Vega-Lite):\n\`\`\`json\n${code}\n\`\`\`\n\nThe user's draft instruction: ${instruction.trim() || '(empty — propose useful next edits for this chart)'}\n\nPropose 4 distinct instructions the user could give next. Each is one sentence, concrete (name fields, marks, encodings, colors), and directly applicable to this chart. When the draft is non-empty, the first should be a sharpened version of it and the others meaningful alternatives or extensions.\nRespond with ONLY JSON: {"suggestions": ["...", "...", "...", "..."]}`,
  };
}

/** [model generate]~ r12 (P4, first model step; input r3 + r1 + r5) */
export function widgetDesignPrompt(code: string, instruction: string, graph: GraphContextNode[]): ModelPrompt {
  return {
    system: `You design small interactive control panels (widgets) for Vega-Lite charts so a person can explore variations without writing code.`,
    user: `Exploration history (graph of charts so far):\n${graphContext(graph)}\n\nCurrent chart (Vega-Lite):\n\`\`\`json\n${code}\n\`\`\`\n\nWhat the user wants to control: ${instruction.trim() || '(not specified — choose the 2-4 most useful things to vary)'}\n\nDesign 1 to 5 widgets. Each widget is an object:
{"name": snake_case identifier, "label": short label, "kind": "slider"|"select"|"color"|"checkbox"|"text", "default": value matching the current chart, "min"/"max"/"step" (sliders only), "options": [...] (select only; for field choices list actual field names that exist in the data), "description": one short sentence}
Respond with ONLY JSON: {"widgets": [ ... ]}`,
  };
}

/** r13 → [model generate]~ r14 (P4, second model step) */
export function widgetTemplatePrompt(code: string, instruction: string, widgets: WidgetSpec[]): ModelPrompt {
  return {
    system: `${VL_EXPERT}\nYou turn a Vega-Lite spec into a parameterised template. Wherever a widget value should go, write the JSON string "{{widget_name}}" (the whole string value). It will be replaced by the widget's value with its proper JSON type (number, boolean, or string). A placeholder may also appear inside a longer string, e.g. "Cars by {{x_field}}".`,
    user: `Chart (Vega-Lite):\n\`\`\`json\n${code}\n\`\`\`\n\nUser request: ${instruction || '(none)'}\n\nWidgets:\n\`\`\`json\n${JSON.stringify(widgets, null, 2)}\n\`\`\`\n\nWrite the template. Use every widget at least once. With every placeholder replaced by its widget's default, the template must render the same chart as now. ${SPEC_ONLY}`,
  };
}

/** r27 → [model generate]~ r28 (P10, first model step) */
export function blendInstructionPrompt(codes: { id: string; label: string; code: string }[], graph: GraphContextNode[]): ModelPrompt {
  return {
    system: `You are a visualization designer. Given several charts from an exploration, you describe one new chart that blends their most useful ideas.`,
    user: `Exploration history:\n${graphContext(graph)}\n\nSelected charts:\n${codes.map((c) => `## ${c.id} "${c.label}"\n\`\`\`json\n${c.code}\n\`\`\``).join('\n\n')}\n\nWrite one instruction (2-4 sentences) describing a single new chart that combines the strengths of the selected charts (which data, which encodings/marks/styling to take from which chart). Respond with ONLY JSON: {"instruction": "..."}`,
  };
}

/** r28 (+ r26*) → [model generate]~ r29 (P10, second model step) */
export function blendCodePrompt(codes: { id: string; label: string; code: string }[], instruction: string): ModelPrompt {
  return {
    system: `${VL_EXPERT}\nYou create a new chart from an instruction, reusing data sources and encodings from source charts.`,
    user: `Source charts:\n${codes.map((c) => `## ${c.id} "${c.label}"\n\`\`\`json\n${c.code}\n\`\`\``).join('\n\n')}\n\nInstruction: ${instruction}\n\n${SPEC_ONLY}`,
  };
}

/** r34 → [model extract]~ r35 (P11) */
export function extractPrompt(code: string, instruction: string): ModelPrompt {
  return {
    system: `${VL_EXPERT}\nYou extract a part of an existing chart into a new standalone chart: a subset of the data, a single view or layer, a specific aggregate, or a detail the user points to. The result should focus only on the extracted part.`,
    user: `Source chart (Vega-Lite):\n\`\`\`json\n${code}\n\`\`\`\n\nWhat to extract: ${instruction}\n\n${SPEC_ONLY}`,
  };
}

/** r39 → [model extract]~ r40 (P12) */
export function comparePrompt(codes: { id: string; label: string; code: string }[]): ModelPrompt {
  return {
    system: `You compare Vega-Lite charts and explain, in plain language for a non-programmer, how they differ in data, transformations, encodings, marks and styling, and what each one reveals.`,
    user: `Charts:\n${codes.map((c) => `## ${c.id} "${c.label}"\n\`\`\`json\n${c.code}\n\`\`\``).join('\n\n')}\n\nRespond with ONLY JSON:
{"summary": "1-2 sentence overview", "points": [{"text": "one specific difference or observation", "nodeIds": ["ids of the chart(s) this point is about, from: ${codes.map((c) => c.id).join(', ')}"]}]}
Give 3-8 points. Every point must reference at least one of the chart ids.`,
  };
}
