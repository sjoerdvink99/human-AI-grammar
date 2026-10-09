// One function per model operation in design.json. Each prompt is built only from the representations
// in the state that precedes that operation.
import { callModel } from './llm.ts';
import {
  CHART_TYPES,
  FONTS,
  INSIGHT_LABELS,
  LINK_RELATIONS,
  type ChartSpec,
  type Highlight,
  type Icon,
  type IconKeyword,
  type StoryLink,
  type StoryPiece,
  type StoryUnit,
  type Style,
} from '../shared/types.ts';
import {
  sanitizeSvg,
  validateCharts,
  validateHighlights,
  validateIconKeywords,
  validatePieces,
  validateStyle,
  validateUnits,
} from '../shared/validate.ts';

const MODEL_1_SYSTEM =
  'You are the language model inside an infographic authoring tool. You turn documents into concise, faithful visual stories. ' +
  'Never invent facts or numbers that are not in the provided material. Answer only with the requested structured output.';

const MODEL_2_SYSTEM =
  'You are an icon generator. You draw simple, flat, single-concept SVG icons in a consistent style for infographics. ' +
  'Answer only with the requested structured output.';

const piecesText = (pieces: StoryPiece[]) => pieces.map((p) => `- [${p.id}] ${p.title}: ${p.summary}`).join('\n');
const unitsText = (units: StoryUnit[]) => units.map((u) => `- [${u.id}] (piece ${u.pieceId}, ${u.label}) ${u.text}`).join('\n');

// ---------- Process 1 ----------

/** P1.1 [model_1 extract]: source_text_1 + story_goal_1 → story_pieces_1* + story_links_1 */
export async function extractStoryPieces(sourceText: string, storyGoal: string) {
  const raw = await callModel<{ pieces: unknown; links: unknown }>('model_1', {
    operation: 'extract story pieces',
    system: MODEL_1_SYSTEM,
    prompt: `Story goal (what the infographic must tell):
${storyGoal || '(none given; tell the document\'s main message)'}

Document:
"""
${sourceText.slice(0, 60000)}
"""

Extract the 3 to 6 main parts ("story pieces") of an infographic story that serves the goal, in narrative order.
Each piece has an id (p1, p2, ...), a short title (max 6 words), and a one-sentence summary.
Then list the narrative relations between pieces as links {from, to, relation}, where relation is one of:
${LINK_RELATIONS.join(', ')}.
- sequence: to follows from in time or steps
- cause: from causes or leads to to
- contrast: the pieces are opposed or compared
- elaboration: to details or exemplifies from
- parallel: the pieces are sibling aspects of the same theme`,
    schema: {
      type: 'object',
      required: ['pieces', 'links'],
      properties: {
        pieces: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'title', 'summary'],
            properties: { id: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' } },
          },
        },
        links: {
          type: 'array',
          items: {
            type: 'object',
            required: ['from', 'to', 'relation'],
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              relation: { type: 'string', enum: [...LINK_RELATIONS] },
            },
          },
        },
      },
    },
  });
  return validatePieces(raw);
}

/** P1.2 [model_1 extract]: story_pieces_1* + story_links_1 → + story_units_1* + insight_labels_1* */
export async function extractStoryUnits(sourceText: string, storyGoal: string, pieces: StoryPiece[], links: StoryLink[]) {
  const raw = await callModel<{ units: unknown }>('model_1', {
    operation: 'extract story units',
    system: MODEL_1_SYSTEM,
    prompt: `Story goal: ${storyGoal || '(none)'}

Story pieces:
${piecesText(pieces)}

Narrative links: ${links.map((l) => `${l.from} -${l.relation}-> ${l.to}`).join('; ') || 'none'}

Document:
"""
${sourceText.slice(0, 60000)}
"""

For each story piece, extract 1 to 3 short story units: self-contained statements of at most 20 words, taken from the document,
keeping exact numbers where the document gives them. Give each unit a pieceId and a data-insight label, one of:
${INSIGHT_LABELS.join(', ')}.
- value: a single number or fact with a number
- trend: change over time
- comparison: two or more quantities compared
- proportion: a part of a whole (percent, share)
- rank: an ordering or top-N
- distribution: spread across categories or ranges
- qualitative: no numeric content`,
    schema: {
      type: 'object',
      required: ['units'],
      properties: {
        units: {
          type: 'array',
          items: {
            type: 'object',
            required: ['pieceId', 'text', 'label'],
            properties: {
              pieceId: { type: 'string' },
              text: { type: 'string' },
              label: { type: 'string', enum: [...INSIGHT_LABELS] },
            },
          },
        },
      },
    },
  });
  return validateUnits(raw, pieces);
}

// ---------- Process 2 ----------

/** P2.1 [model_1 extract]: story_units_2* + insight_labels_1* → highlights_1* */
export async function extractHighlights(units: StoryUnit[]): Promise<Highlight[]> {
  const raw = await callModel<{ highlights: unknown }>('model_1', {
    operation: 'extract highlights',
    system: MODEL_1_SYSTEM,
    prompt: `Story units (id, insight label, text):
${unitsText(units)}

For each unit, pick the 1 or 2 most important phrases to visually emphasize (numbers with their unit, key terms).
Each phrase MUST be copied verbatim from that unit's text and be at most 6 words.`,
    schema: {
      type: 'object',
      required: ['highlights'],
      properties: {
        highlights: {
          type: 'array',
          items: {
            type: 'object',
            required: ['unitId', 'phrase'],
            properties: { unitId: { type: 'string' }, phrase: { type: 'string' } },
          },
        },
      },
    },
  });
  return validateHighlights(raw, units);
}

/** P2.2 [model_1 generate]~: story_units_2* + insight_labels_1* + highlights_1* → icon_keywords_1* */
export async function generateIconKeywords(
  units: StoryUnit[],
  highlights: Highlight[],
  pieceIds: string[],
): Promise<IconKeyword[]> {
  const raw = await callModel<{ keywords: unknown }>('model_1', {
    operation: 'generate icon keywords',
    system: MODEL_1_SYSTEM,
    prompt: `Story units grouped by piece (id, insight label, text):
${unitsText(units)}

Highlighted phrases: ${highlights.map((h) => `"${h.phrase}"`).join(', ') || 'none'}

For each piece (${pieceIds.join(', ')}), suggest ONE concrete, drawable, semantic keyword (1-2 words, a noun such as "factory", "piggy bank", "globe")
that a simple icon could depict to represent the piece's units.`,
    schema: {
      type: 'object',
      required: ['keywords'],
      properties: {
        keywords: {
          type: 'array',
          items: {
            type: 'object',
            required: ['pieceId', 'keyword'],
            properties: { pieceId: { type: 'string' }, keyword: { type: 'string' } },
          },
        },
      },
    },
  });
  return validateIconKeywords(raw, pieceIds.map((id) => ({ id, title: id, summary: '' })));
}

/** P2.3 [model_1 translate]: story_units_2* + insight_labels_1* + highlights_1* + icon_keywords_1* → charts_1* */
export async function translateCharts(units: StoryUnit[], highlights: Highlight[]): Promise<ChartSpec[]> {
  const numeric = units.filter((u) => /\d/.test(u.text) && u.label !== 'qualitative');
  if (numeric.length === 0) return [];
  const raw = await callModel<{ charts: unknown }>('model_1', {
    operation: 'translate charts',
    system: MODEL_1_SYSTEM,
    prompt: `Story units containing numbers (id, insight label, text):
${unitsText(numeric)}

Highlighted phrases: ${highlights.filter((h) => numeric.some((u) => u.id === h.unitId)).map((h) => `[${h.unitId}] "${h.phrase}"`).join(', ') || 'none'}

Translate each unit whose numbers can be meaningfully charted into a chart spec. Use ONLY numbers stated in the unit text.
Chart type is one of ${CHART_TYPES.join(', ')}; match it to the insight label:
trend→line, comparison/rank/distribution→bar, proportion→donut or pie (add the remainder as "Other" when the share is of 100%),
a single value→number or pictograph (pictograph for percentages or "x in 10").
Give a short title and the unit of measure ("%", "$", "people", ...). Skip units that cannot be charted.`,
    schema: {
      type: 'object',
      required: ['charts'],
      properties: {
        charts: {
          type: 'array',
          items: {
            type: 'object',
            required: ['unitId', 'type', 'title', 'unit', 'data'],
            properties: {
              unitId: { type: 'string' },
              type: { type: 'string', enum: [...CHART_TYPES] },
              title: { type: 'string' },
              unit: { type: 'string' },
              data: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['label', 'value'],
                  properties: { label: { type: 'string' }, value: { type: 'number' } },
                },
              },
            },
          },
        },
      },
    },
  });
  return validateCharts(raw, numeric);
}

// ---------- Process 3 & 4 ----------

const STYLE_SCHEMA = {
  type: 'object',
  required: ['palette', 'titleFont', 'bodyFont', 'tone', 'rationale'],
  properties: {
    palette: {
      type: 'object',
      required: ['background', 'primary', 'secondary', 'accent', 'text', 'muted'],
      properties: Object.fromEntries(
        ['background', 'primary', 'secondary', 'accent', 'text', 'muted'].map((k) => [
          k,
          { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        ]),
      ),
    },
    titleFont: { type: 'string', enum: [...FONTS] },
    bodyFont: { type: 'string', enum: [...FONTS] },
    tone: { type: 'string' },
    rationale: { type: 'string' },
  },
};

const PALETTE_RULES = `The palette has six hex colors: background (light or dark page color), primary, secondary, accent (for highlights),
text (must have strong contrast with background), muted (for secondary text). Fonts must be chosen from: ${FONTS.join(', ')}.`;

/** P3.1 [model_1 generate]~: story_pieces_2* + story_units_2* + icon_keywords_2* → style_1 */
export async function generateStyle(pieces: StoryPiece[], units: StoryUnit[], keywords: IconKeyword[]): Promise<Style> {
  const raw = await callModel<Record<string, unknown>>('model_1', {
    operation: 'generate style',
    system: MODEL_1_SYSTEM,
    prompt: `Story pieces:
${piecesText(pieces)}

Story units:
${unitsText(units)}

Icon keywords: ${keywords.map((k) => k.keyword).join(', ')}

Recommend a visual style that fits the story's semantic topic and emotional tone.
${PALETTE_RULES}
Also give the tone in 2-4 words and a one-sentence rationale.`,
    schema: STYLE_SCHEMA,
  });
  return validateStyle(raw);
}

/** P4.2 [model_1 generate]~: style_1 + story_pieces_2* + refresh_request_1 → style_1 (new colors) */
export async function refreshColors(style: Style, pieces: StoryPiece[], previous: Style['palette'][]): Promise<Style> {
  const raw = await callModel<Record<string, unknown>>('model_1', {
    operation: 'refresh colors',
    system: MODEL_1_SYSTEM,
    prompt: `Story pieces:
${piecesText(pieces)}

Current style: ${JSON.stringify(style)}
Palettes already suggested (do not repeat them): ${JSON.stringify(previous)}

The user asked for alternative colors. Propose a clearly different palette that still fits the story's topic and tone.
Keep the current fonts unless they clash. ${PALETTE_RULES}`,
    schema: STYLE_SCHEMA,
  });
  const next = validateStyle(raw);
  return { ...next, titleFont: style.titleFont, bodyFont: style.bodyFont };
}

/** P3.3 [model_2 generate]~: style_2 + icon_keywords_2* → icons_1* */
export async function generateIcons(style: Style, keywords: IconKeyword[]): Promise<Icon[]> {
  const raw = await callModel<{ icons: { pieceId: string; svg: string }[] }>('model_2', {
    operation: 'generate icons',
    system: MODEL_2_SYSTEM,
    prompt: `Draw one icon per keyword:
${keywords.map((k) => `- ${k.pieceId}: ${k.keyword}`).join('\n')}

Requirements for every icon:
- a complete <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"> element, no width/height attributes
- flat style, only <path>, <circle>, <rect>, <ellipse>, <polygon>, <polyline>, <line>, <g>
- use only these colors: ${style.palette.primary}, ${style.palette.secondary}, ${style.palette.accent}, and white
- no text, no gradients, no images, no scripts, at most 2500 characters
- consistent stroke widths and visual weight across icons`,
    schema: {
      type: 'object',
      required: ['icons'],
      properties: {
        icons: {
          type: 'array',
          items: {
            type: 'object',
            required: ['pieceId', 'svg'],
            properties: { pieceId: { type: 'string' }, svg: { type: 'string' } },
          },
        },
      },
    },
  });
  const out: Icon[] = [];
  for (const k of keywords) {
    const found = raw.icons?.find((i) => i.pieceId === k.pieceId);
    const svg = found ? sanitizeSvg(found.svg) : null;
    out.push({ pieceId: k.pieceId, keyword: k.keyword, svg: svg ?? fallbackIcon(k.keyword, style) });
  }
  return out;
}

/** Used only when model_2 returns invalid SVG for a keyword: a monogram badge, so composition never breaks. */
function fallbackIcon(keyword: string, style: Style) {
  const letter = (keyword[0] ?? '?').toUpperCase().replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="${style.palette.primary}"/><text x="32" y="42" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">${letter}</text></svg>`;
}
