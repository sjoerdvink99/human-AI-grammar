import { Router, type Request, type Response } from 'express';
import { callModel } from './llm.ts';
import { FINANCIAL_KNOWLEDGE } from './knowledge.ts';
import { matchDataset, datasetCatalog } from './datasets.ts';
import { matchKnowledge, applySelection, type DataSelection } from './tools.ts';
import { synthesize } from './tts.ts';
import { sanitizeSvg, validateScript, validateGrid } from './validate.ts';
import {
  ATTRIBUTE_LABELS, ANIMATION_EFFECTS, EFFECT_DESCRIPTIONS,
  type AttributeLabel, type Script, type ImageSettings, type Table, type TimeRange, type KnowledgeEntry, type AnimationPlan, type KnowledgeMatch,
} from '../shared/types.ts';

export const api = Router();

const wrap = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); } catch (e) {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

const str = { type: 'string' } as const;
const strArr = { type: 'array', items: str } as const;
const scriptText = (s: Script) => JSON.stringify(s, null, 1);

// ---------- static resources ----------
api.get('/knowledge', (_req, res) => res.json(FINANCIAL_KNOWLEDGE));
api.get('/datasets', (_req, res) => res.json(datasetCatalog()));

// ---------- Process 1 ----------
/** [model_1 decompose]: source_fragments* -> semantic_chunks* */
api.post('/decompose', wrap(async (req) => {
  const fragments: string[] = req.body.source_fragments ?? [];
  if (!fragments.some((f) => f.trim())) throw new Error('No source fragments given');
  const out = await callModel<{ semantic_chunks: string[] }>({
    role: 'model_1',
    system: 'You are a financial news analyst who decomposes source text into semantic chunks for a data-video script.',
    prompt: `Decompose the following source fragments into semantic chunks. Each chunk is ONE self-contained statement (a fact, figure, event, cause, comparison or outlook) rewritten so it can be understood on its own. Keep all numbers and dates exactly. Drop boilerplate and duplicates. Keep the original order. 4-14 chunks.\n\nSOURCE FRAGMENTS:\n${fragments.map((f, i) => `[${i + 1}] ${f.trim()}`).join('\n\n')}`,
    schema: { type: 'object', properties: { semantic_chunks: strArr }, required: ['semantic_chunks'] },
  });
  const chunks = out.semantic_chunks.map((c) => c.trim()).filter(Boolean);
  if (!chunks.length) throw new Error('Model returned no chunks');
  return { semantic_chunks: chunks };
}));

/** [tool_1 match]: semantic_chunks* + financial_knowledge* -> knowledge_matches* */
api.post('/match-knowledge', wrap(async (req) => {
  const chunks: string[] = req.body.semantic_chunks;
  const knowledge: KnowledgeEntry[] = req.body.financial_knowledge ?? FINANCIAL_KNOWLEDGE;
  return { knowledge_matches: matchKnowledge(chunks, knowledge) };
}));

/** [model_1 assign]: semantic_chunks* + knowledge_matches* -> attribute_labels* */
api.post('/assign', wrap(async (req) => {
  const chunks: string[] = req.body.semantic_chunks;
  const matches: KnowledgeMatch[] = req.body.knowledge_matches ?? [];
  const out = await callModel<{ labels: { index: number; label: AttributeLabel }[] }>({
    role: 'model_1',
    system: 'You classify statements in financial narratives by their narrative attribute.',
    prompt: `Assign exactly one narrative attribute to each chunk. Attributes:\n- background: context or definitions the audience needs\n- event: something that happened at a specific time\n- trend: a change or movement of a measure over time\n- comparison: contrasts two or more values, periods or entities\n- cause: explains why something happened (cause-effect)\n- outlook: expectation, forecast or what comes next\n- risk: uncertainty, warning, or downside\n\nUse the matched financial knowledge to understand the terms.\n\n${chunks.map((c, i) => `CHUNK ${i}: ${c}\n  knowledge: ${(matches.find((m) => m.chunkIndex === i)?.entries ?? []).map((e) => `${e.term} — ${e.text}`).join(' | ') || '(none)'}`).join('\n')}`,
    schema: {
      type: 'object',
      properties: { labels: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, label: { type: 'string', enum: [...ATTRIBUTE_LABELS] } }, required: ['index', 'label'] } } },
      required: ['labels'],
    },
  });
  // Enforce: one valid label per chunk, in chunk order.
  const attribute_labels = chunks.map((_, i) => {
    const l = out.labels.find((x) => x.index === i)?.label;
    return (ATTRIBUTE_LABELS as readonly string[]).includes(l ?? '') ? l! : 'background';
  });
  return { attribute_labels };
}));

/** [model_1 compose]~: semantic_chunks* + attribute_labels* -> narrative_sections* */
api.post('/compose-sections', wrap(async (req) => {
  const chunks: string[] = req.body.semantic_chunks;
  const labels: AttributeLabel[] = req.body.attribute_labels;
  const out = await callModel<{ narrative_sections: string[] }>({
    role: 'model_1',
    system: 'You are a scriptwriter for short narrated financial data videos aimed at a general audience.',
    prompt: `Compose the labelled chunks into 3-6 narrative sections that form a coherent story arc (typically background → events/trends → causes/comparisons → outlook/risks). Each section is one spoken paragraph of 1-3 short sentences (max ~45 words), plain language, keep exact numbers. Group chunks that belong together; you may reorder for narrative flow.\n\n${chunks.map((c, i) => `[${labels[i]}] ${c}`).join('\n')}`,
    schema: { type: 'object', properties: { narrative_sections: strArr }, required: ['narrative_sections'] },
  });
  const sections = out.narrative_sections.map((s) => s.trim()).filter(Boolean);
  if (!sections.length) throw new Error('Model returned no sections');
  return { narrative_sections: sections };
}));

/** [model_1 compose]~: narrative_sections* -> script_1 (record) */
api.post('/compose-script', wrap(async (req) => {
  const sections: string[] = req.body.narrative_sections;
  const out = await callModel<Script>({
    role: 'model_1',
    system: 'You turn narrative text into a structured data-video script.',
    prompt: `Turn these narrative sections into a data-video script. Keep one script section per narrative section, in order. For each section provide:\n- heading: 2-6 word title\n- narration: the spoken text (may lightly edit the section for speech)\n- attribute: one of ${ATTRIBUTE_LABELS.join(', ')}\n- data_entities: the measurable things that a chart could show (e.g. "inflation", "S&P 500", "federal funds rate"), may be empty\n- visual_cue: one sentence describing what should be on screen\nAlso give the whole video a short title.\n\n${sections.map((s, i) => `SECTION ${i + 1}: ${s}`).join('\n')}`,
    schema: {
      type: 'object',
      properties: {
        title: str,
        sections: { type: 'array', items: { type: 'object', properties: { heading: str, narration: str, attribute: { type: 'string', enum: [...ATTRIBUTE_LABELS] }, data_entities: strArr, visual_cue: str }, required: ['heading', 'narration', 'attribute', 'data_entities', 'visual_cue'] } },
      },
      required: ['title', 'sections'],
    },
  });
  return { script: validateScript(out) };
}));

// ---------- Process 3 / 4 ----------
/** [model_1 generate]~: script + image_settings -> visual_metaphor */
api.post('/visual-metaphor', wrap(async (req) => {
  const script: Script = req.body.script;
  const settings: ImageSettings = req.body.image_settings;
  const out = await callModel<{ visual_metaphor: string }>({
    role: 'model_1',
    system: 'You are an art director for explainer videos about finance.',
    prompt: `Propose ONE overarching visual metaphor that ties the whole video together visually (e.g. "the economy as a ship navigating a storm"). It must suit the story, work for both illustrations and chart styling, and fit the settings. Describe it in 2-3 sentences: the metaphor, its key visual elements, and how they map onto the story's concepts.\n\nIMAGE SETTINGS: style=${settings.style}; palette=${settings.palette}; mood=${settings.mood}\n\nSCRIPT:\n${scriptText(script)}`,
    schema: { type: 'object', properties: { visual_metaphor: str }, required: ['visual_metaphor'] },
  });
  return { visual_metaphor: out.visual_metaphor.trim() };
}));

/** [model_1 expand]~: visual_metaphor + script + image_settings -> image_prompts* */
api.post('/image-prompts', wrap(async (req) => {
  const script: Script = req.body.script;
  const settings: ImageSettings = req.body.image_settings;
  const metaphor: string = req.body.visual_metaphor;
  const out = await callModel<{ image_prompts: { section_id: string; prompt: string }[] }>({
    role: 'model_1',
    system: 'You write prompts for an illustration generator.',
    prompt: `Expand the visual metaphor into one illustration prompt per script section. Each prompt (40-80 words) describes a single scene: subject, composition, key objects, colours and style, consistent with the metaphor and settings. Leave generous empty space on one side for caption text. No text or numbers inside the image.\n\nVISUAL METAPHOR: ${metaphor}\nSETTINGS: style=${settings.style}; palette=${settings.palette}; mood=${settings.mood}; aspect=${settings.aspect}\n\nSECTIONS:\n${script.sections.map((s) => `id=${s.id} | ${s.heading} | ${s.narration} | cue: ${s.visual_cue}`).join('\n')}`,
    schema: { type: 'object', properties: { image_prompts: { type: 'array', items: { type: 'object', properties: { section_id: str, prompt: str }, required: ['section_id', 'prompt'] } } }, required: ['image_prompts'] },
  });
  // Enforce one prompt per section, in section order.
  const image_prompts = script.sections.map((s, i) => {
    const p = out.image_prompts.find((x) => x.section_id === s.id) ?? out.image_prompts[i];
    if (!p) throw new Error(`No prompt for section ${s.id}`);
    return { sectionId: s.id, prompt: p.prompt.trim() };
  });
  return { image_prompts };
}));

const ASPECT: Record<string, [number, number]> = { '16:9': [960, 540], '4:3': [800, 600], '1:1': [600, 600] };

/** [model_2 generate]~: image_prompt -> illustration (SVG). model_2 is an image generator; emulated with SVG authoring. */
api.post('/illustrate', wrap(async (req) => {
  const prompt: string = req.body.image_prompt;
  const [w, h] = ASPECT[req.body.aspect as string] ?? ASPECT['16:9'];
  const out = await callModel<{ svg: string }>({
    role: 'model_2',
    system: 'You are an illustration generator. You output a single self-contained SVG illustration.',
    prompt: `Draw this illustration as SVG.\nRequirements: root <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">; fill the full background; use shapes, gradients and paths only; no <text>, no scripts, no external images or fonts; under 12000 characters; flat vector-illustration quality with a clear focal subject.\n\nPROMPT: ${prompt}`,
    schema: { type: 'object', properties: { svg: str }, required: ['svg'] },
    timeoutMs: 300_000,
  });
  return { svg: sanitizeSvg(out.svg, w, h) };
}));

// ---------- Process 5 / 6 ----------
/** [tool_2 match]: script + time_range -> chart_data */
api.post('/match-dataset', wrap(async (req) => {
  const script: Script = req.body.script;
  const range: TimeRange = req.body.time_range;
  return matchDataset(script, range, req.body.dataset_id);
}));

/** [model_1 select]: script + uploaded_table + time_range -> chart_data */
api.post('/select-data', wrap(async (req) => {
  const script: Script = req.body.script;
  const table: Table = req.body.uploaded_table;
  const range: TimeRange = req.body.time_range;
  if (!table?.columns?.length) throw new Error('No uploaded table');
  const sample = table.rows.slice(0, 8);
  const distinct = Object.fromEntries(table.columns.map((c) => [c, [...new Set(table.rows.map((r) => r[c]))].slice(0, 12)]));
  const sel = await callModel<DataSelection>({
    role: 'model_1',
    system: 'You select the data from a table that best supports a data-video script.',
    prompt: `Select the part of the uploaded table that the script's narrative is about, so it can be charted.\nReturn: x (the column for the x axis, usually a date/period), y (1-3 numeric value columns), seriesColumn (a categorical column distinguishing series, or null), filters (column + allowed values to keep only rows the story is about; empty list if none), dateColumn (the column holding dates for the time range filter, or null).\nTime range requested: ${range.start || 'any'} to ${range.end || 'any'}.\n\nSCRIPT:\n${scriptText(script)}\n\nTABLE COLUMNS: ${table.columns.join(', ')}\nDISTINCT VALUES (first 12): ${JSON.stringify(distinct)}\nSAMPLE ROWS: ${JSON.stringify(sample)}`,
    schema: {
      type: 'object',
      properties: {
        x: { type: 'string', enum: table.columns }, y: { type: 'array', items: { type: 'string', enum: table.columns } },
        seriesColumn: { type: ['string', 'null'] }, dateColumn: { type: ['string', 'null'] },
        filters: { type: 'array', items: { type: 'object', properties: { column: str, values: strArr }, required: ['column', 'values'] } },
      },
      required: ['x', 'y', 'filters'],
    },
  });
  const data = applySelection(table, sel, range);
  if (!data.rows.length) throw new Error('Selection produced no rows — adjust the time range or table');
  return { chart_data: data, selection: sel };
}));

// ---------- Process 7 ----------
/** [model_1 generate]~: chart_data + visual_metaphor -> vega_spec */
api.post('/vega-spec', wrap(async (req) => {
  const data: Table = req.body.chart_data;
  const metaphor: string = req.body.visual_metaphor ?? '';
  const types = Object.fromEntries(data.columns.map((c) => [c, typeof data.rows.find((r) => r[c] !== null)?.[c]]));
  const out = await callModel<{ spec_json: string }>({
    role: 'model_1',
    system: 'You write Vega-Lite v5 specifications for clean, broadcast-quality financial charts.',
    prompt: `Write a Vega-Lite v5 spec for this data, styled to echo the visual metaphor (colours, mark choice, mood) while staying accurate and readable.\nRules:\n- Do NOT include data values; use "data": {"name": "table"} (data is injected).\n- Use only these fields: ${JSON.stringify(types)}.\n- Single view or layer (no concat/facet/repeat); width 640, height 360; no interactive params/selections.\n- Dates like "2020-01" are temporal fields.\n- If there is a "series" field with several values, encode it as color.\nReturn the spec as a JSON string in spec_json.\n\nVISUAL METAPHOR: ${metaphor || '(none)'}\nSOURCE: ${data.source ?? ''}\nSAMPLE ROWS: ${JSON.stringify(data.rows.slice(0, 6))}\nROW COUNT: ${data.rows.length}`,
    schema: { type: 'object', properties: { spec_json: str }, required: ['spec_json'] },
  });
  let spec: Record<string, unknown>;
  try { spec = JSON.parse(out.spec_json); } catch { throw new Error('Model returned invalid JSON for the Vega-Lite spec'); }
  return { vega_spec: spec };
}));

// ---------- Process 9 / 10 ----------
/** [model_1 generate]~: vega_spec + script + financial_knowledge* + animation_effects* -> animation_plans* */
api.post('/animation-plans', wrap(async (req) => {
  const spec = req.body.vega_spec;
  const script: Script = req.body.script;
  const knowledge: KnowledgeEntry[] = req.body.financial_knowledge ?? FINANCIAL_KNOWLEDGE;
  const fieldValues: Record<string, (string | number)[]> = req.body.field_values ?? {};
  const specNoData = { ...spec, data: undefined, datasets: undefined };
  const out = await callModel<{ animation_plans: Omit<AnimationPlan, 'id'>[] }>({
    role: 'model_1',
    system: 'You plan narrated chart animations for financial data videos.',
    prompt: `Plan a sequence of chart animations that tells the script's story on this chart. Each plan = one narration sentence spoken while one effect plays on the marks it targets.\nRules:\n- 1-3 plans per script section that has something the chart can show; skip sections the chart cannot show. 3-10 plans total, in story order.\n- effect must be one of the library effects below.\n- target.field must be a data field; target.values must be values that exist (use [] to target all marks). For temporal fields pick existing values from the list.\n- narration: one spoken sentence (max 30 words), based on the script, using the financial knowledge to explain terms where helpful.\n- annotation: a 2-8 word on-screen label (empty if none).\n- sectionId: the id of the script section.\n\nEFFECT LIBRARY:\n${ANIMATION_EFFECTS.map((e) => `- ${e}: ${EFFECT_DESCRIPTIONS[e]}`).join('\n')}\n\nCHART SPEC (data omitted): ${JSON.stringify(specNoData)}\nFIELD VALUES: ${JSON.stringify(fieldValues)}\n\nSCRIPT:\n${scriptText(script)}\n\nFINANCIAL KNOWLEDGE:\n${knowledge.map((k) => `- ${k.term}: ${k.text}`).join('\n')}`,
    schema: {
      type: 'object',
      properties: {
        animation_plans: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sectionId: str, narration: str, effect: { type: 'string', enum: [...ANIMATION_EFFECTS] }, annotation: str,
              target: { type: 'object', properties: { field: str, values: { type: 'array', items: { type: ['string', 'number'] } } }, required: ['field', 'values'] },
            },
            required: ['sectionId', 'narration', 'effect', 'target', 'annotation'],
          },
        },
      },
      required: ['animation_plans'],
    },
  });
  const sectionIds = new Set(script.sections.map((s) => s.id));
  const plans: AnimationPlan[] = out.animation_plans
    .filter((p) => (ANIMATION_EFFECTS as readonly string[]).includes(p.effect) && p.narration?.trim())
    .map((p, i) => ({ ...p, id: `a${i + 1}`, sectionId: sectionIds.has(p.sectionId) ? p.sectionId : script.sections[0].id, annotation: p.annotation ?? '' }));
  if (!plans.length) throw new Error('Model returned no valid animation plans');
  return { animation_plans: plans };
}));

/** [tool_4 translate]: animation_plans* -> narration_segments* + word_timings* */
api.post('/tts', wrap(async (req) => {
  const plans: { id: string; narration: string }[] = req.body.plans;
  const results = await Promise.all(plans.map((p) => synthesize(p.id, p.narration, req.body.voice)));
  return { narration_segments: results.map((r) => r.segment), word_timings: results.map((r) => r.timings) };
}));

// ---------- Process 11 / 12 ----------
/** [model_3 extract]: image -> saliency map (rows x cols grid). model_3 is a saliency model; emulated. */
api.post('/saliency', wrap(async (req) => {
  const svg: string = req.body.svg;
  const rows = 6, cols = 8;
  const context: string = req.body.context ?? '';
  const out = await callModel<{ grid: number[][] }>({
    role: 'model_3',
    system: 'You are a visual saliency model. Given an image as SVG markup, you predict where human viewers will look.',
    prompt: `Predict a visual saliency map for this image on a ${rows}x${cols} grid (rows top→bottom, columns left→right). Each value is 0..1: high where the focal subject, high-contrast shapes, highlighted data marks, faces or text are; low for empty background. Mentally render the SVG using its coordinates (viewBox) to decide which grid cells contain the salient content.${context ? `\nContext: ${context}` : ''}\n\nSVG:\n${svg.slice(0, 16000)}`,
    schema: { type: 'object', properties: { grid: { type: 'array', items: { type: 'array', items: { type: 'number' } } } }, required: ['grid'] },
  });
  return { saliency: validateGrid(out.grid, rows, cols) };
}));
