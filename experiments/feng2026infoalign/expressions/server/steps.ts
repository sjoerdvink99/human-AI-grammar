import { callModelJson } from './llm.ts';
import {
  validateCharts,
  validateHighlights,
  validateIconKeywords,
  validateIcons,
  validateStory,
  validateUnits,
  validateStyle,
} from './validate.ts';
import {
  FONT_CHOICES,
  INSIGHT_TYPES,
  type IconKeyword,
  type InsightLabel,
  type Highlight,
  type Style,
  type StoryPiece,
  type StoryUnit,
} from '../shared/types.ts';

// One function per model operation in design.json. Each prompt is built only from the
// representations in the state that precedes the operation.

const JSON_ONLY = 'You are a component inside an infographic authoring tool. Respond with a single JSON object and nothing else. No markdown, no commentary.';

const unitsBlock = (units: StoryUnit[], labels?: InsightLabel[]) =>
  units
    .map((u) => {
      const l = labels?.find((x) => x.unitId === u.id)?.label;
      return `- ${u.id}${l ? ` [${l}]` : ''}: ${u.text}`;
    })
    .join('\n');

/** P1: (source_text_1 + story_goal_1) -> [model_1 extract] -> story_pieces_1* + story_links_1 */
export function extractStory(source_text: string, story_goal: string) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `Read the source text and extract the story that serves the story goal.
Split it into 3-6 ordered story pieces: each is a coherent narrative segment (a short title and 1-3 sentences that paraphrase or quote the source). Keep only content relevant to the goal. Do not invent facts.
Then link the pieces into a narrative graph: edges from one piece to another with a short relation such as "then", "because", "contrasts with", "leads to", "for example".

Story goal: ${story_goal}

Source text:
"""
${source_text}
"""

JSON schema:
{"story_pieces":[{"id":"p1","title":"...","text":"..."}],"story_links":[{"from":"p1","to":"p2","relation":"then"}]}`,
    },
    validateStory,
  );
}

/** P1: story_pieces_1* + story_links_1 -> [model_1 extract] -> + story_units_1* + insight_labels_1* */
export function extractUnits(story_pieces: StoryPiece[], story_links: { edges: { from: string; to: string; relation: string }[] }) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `Break each story piece into 1-3 story units. A story unit is one short, self-contained statement (max ~20 words) carrying a single insight that could become one infographic block. Keep numbers exactly as stated. Do not invent facts.
Label each unit with exactly one insight type from: ${INSIGHT_TYPES.join(', ')}.
- value: a single notable number; proportion: part of a whole / percentage; comparison: two or more items compared; trend: change over time; rank: ordering/top-N; distribution: spread across categories; other: qualitative.

Story pieces:
${story_pieces.map((p) => `- ${p.id} "${p.title}": ${p.text}`).join('\n')}

Story links:
${story_links.edges.map((e) => `- ${e.from} -(${e.relation})-> ${e.to}`).join('\n') || '(none)'}

JSON schema:
{"story_units":[{"pieceId":"p1","text":"...","insight_label":"value"}]}`,
    },
    (raw) => validateUnits(raw, story_pieces),
  );
}

/** P2: story_units_2* + insight_labels_1* -> [model_1 extract] -> highlights_1* */
export function extractHighlights(story_units: StoryUnit[], insight_labels: InsightLabel[]) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `For each story unit, select the single most important span to visually emphasise (usually the key number with its unit, or a 1-4 word key phrase). The span MUST be copied verbatim from the unit text.

Story units (id [insight type]: text):
${unitsBlock(story_units, insight_labels)}

JSON schema:
{"highlights":[{"unitId":"u1","text":"exact span"}]}`,
    },
    (raw) => validateHighlights(raw, story_units),
  );
}

/** P2: + highlights_1* -> [model_1 generate]~ -> icon_keywords_1* */
export function generateIconKeywords(story_units: StoryUnit[], insight_labels: InsightLabel[], highlights: Highlight[]) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `For each story unit, propose one concrete, drawable icon keyword (1-2 words, a physical object or simple symbol, e.g. "coins", "factory", "water drop", "graduation cap"). Avoid abstract words.

Story units (id [insight type]: text — highlight):
${story_units
  .map((u) => {
    const l = insight_labels.find((x) => x.unitId === u.id)?.label ?? 'other';
    const h = highlights.find((x) => x.unitId === u.id)?.text ?? '';
    return `- ${u.id} [${l}]: ${u.text}${h ? ` — "${h}"` : ''}`;
  })
  .join('\n')}

JSON schema:
{"icon_keywords":[{"unitId":"u1","keyword":"coins"}]}`,
    },
    (raw) => validateIconKeywords(raw, story_units),
  );
}

/** P2: units + labels + highlights + icon_keywords -> [model_1 translate] -> charts_1* */
export function translateCharts(
  story_units: StoryUnit[],
  insight_labels: InsightLabel[],
  highlights: Highlight[],
  icon_keywords: IconKeyword[],
) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `Translate story units that contain numbers into small chart specifications. Use ONLY numbers stated in the unit text; never invent data. Skip units without usable numbers.
Chart type by insight type: proportion -> "pie" (add the remainder as "Other" so it sums to 100 when given a percentage); comparison or rank or distribution -> "bar"; trend -> "line" (data points in time order); value -> "number" (one datum) or "pictogram" (one datum 0-100 for a percentage, or "X in 10" style counts with value <= 10).
Give a short chart title (max 6 words) and a valueSuffix such as "%", "$", "M", or "".

Story units (id [insight type]: text — highlight; icon):
${story_units
  .map((u) => {
    const l = insight_labels.find((x) => x.unitId === u.id)?.label ?? 'other';
    const h = highlights.find((x) => x.unitId === u.id)?.text ?? '';
    const k = icon_keywords.find((x) => x.unitId === u.id)?.keyword ?? '';
    return `- ${u.id} [${l}]: ${u.text} — "${h}"; icon: ${k}`;
  })
  .join('\n')}

JSON schema:
{"charts":[{"unitId":"u1","type":"bar","title":"...","data":[{"label":"2020","value":12}],"valueSuffix":"%"}]}`,
    },
    (raw) => validateCharts(raw, story_units),
  );
}

const STYLE_SCHEMA = `JSON schema:
{"name":"style name (2-3 words)","title":"infographic headline (max 9 words)","palette":["#rrggbb","#rrggbb","#rrggbb","#rrggbb","#rrggbb"],"background":"#rrggbb","textColor":"#rrggbb","titleFontIndex":0,"bodyFontIndex":0,"iconStyle":"flat","cornerRadius":8}
Fonts (use the index): ${FONT_CHOICES.map((f, i) => `${i}=${f}`).join('; ')}
iconStyle is one of flat, outline, duotone. Ensure strong contrast between textColor and background, and that palette colours are visible on the background.`;

/** P3: story_pieces_2* + story_units_2* + icon_keywords_2* -> [model_1 generate]~ -> style_1 */
export function generateStyle(story_pieces: StoryPiece[], story_units: StoryUnit[], icon_keywords: IconKeyword[]) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `Design a visual style for an infographic about this story. Choose colours and typography that match its topic and mood, and write a headline.

Story pieces:
${story_pieces.map((p) => `- ${p.title}: ${p.text}`).join('\n')}

Story units:
${unitsBlock(story_units)}

Icon keywords: ${icon_keywords.map((k) => k.keyword).join(', ')}

${STYLE_SCHEMA}`,
    },
    validateStyle,
  );
}

/** P4: style_1 + story_pieces_2* + refresh_request_1 -> [model_1 generate]~ -> style_1 (loop) */
export function refreshStyle(style: Style, story_pieces: StoryPiece[]) {
  return callModelJson(
    {
      role: 'model_1',
      system: JSON_ONLY,
      prompt: `The user asked for a different style suggestion. Propose a clearly different visual style (different palette mood and typography) that still fits the story.

Current style (do not repeat it): ${JSON.stringify(style)}

Story pieces:
${story_pieces.map((p) => `- ${p.title}: ${p.text}`).join('\n')}

${STYLE_SCHEMA}`,
    },
    validateStyle,
  );
}

/** P3: style_2 + icon_keywords_2* -> [model_2 generate]~ -> icons_1* (separate "icon artist" model role) */
export function generateIcons(style: Style, icon_keywords: IconKeyword[]) {
  return callModelJson(
    {
      role: 'model_2',
      system:
        'You are an icon illustrator. You draw minimal, recognisable pictograms as SVG shapes. Respond with a single JSON object only.',
      prompt: `Draw one icon per keyword as SVG inner markup for viewBox "0 0 64 64".
Rules: use only <path>, <circle>, <ellipse>, <rect>, <line>, <polyline>, <polygon>, <g>. No text, no images, no scripts, no gradients, no <svg> wrapper.
Use fill/stroke "currentColor" for the main colour; for "${style.iconStyle}" style ${
        style.iconStyle === 'outline'
          ? 'use stroke="currentColor" stroke-width="3" fill="none"'
          : style.iconStyle === 'duotone'
            ? 'use currentColor plus fill-opacity="0.35" shapes for a second tone'
            : 'use solid fill="currentColor" shapes'
      }. Keep each icon under 1200 characters.

Keywords:
${icon_keywords.map((k) => `- ${k.unitId}: ${k.keyword}`).join('\n')}

JSON schema:
{"icons":[{"unitId":"u1","svg":"<path d=\\"...\\" fill=\\"currentColor\\"/>"}]}`,
      timeoutMs: 300_000,
    },
    (raw) => validateIcons(raw, icon_keywords),
  );
}
