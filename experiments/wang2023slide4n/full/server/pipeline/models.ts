import type { BulletGroup, CellOutputRecord, CellRelevance, CodeGroup, SlideSettings } from '../../shared/types';
import { callModel } from '../model';

// One prompt per model operation; each built only from representations in the preceding state.

const TITLE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
  additionalProperties: false,
};

const MAX_TITLE_WORDS = 12;
export function validateTitle(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('title is not a string');
  let t = raw.replace(/\s+/g, ' ').trim().replace(/^["'`]+|["'`]+$/g, '').replace(/[.:;]$/, '');
  if (!t) throw new Error('empty title');
  const words = t.split(' ');
  if (words.length > MAX_TITLE_WORDS) t = words.slice(0, MAX_TITLE_WORDS).join(' ');
  return t;
}

/** Data-flow among the selected cells, rendered as text edges for the code-documentation model. */
function flowSummary(relevance: CellRelevance, cellIds: string[]): string {
  const idx = new Map(relevance.nodes.map((n) => [n.cellId, n.index + 1]));
  const lines = relevance.edges
    .filter((e) => e.kind === 'dataflow' && cellIds.includes(e.source) && cellIds.includes(e.target))
    .map((e) => `cell ${idx.get(e.source)} -> cell ${idx.get(e.target)} via ${e.identifiers.join(', ')}`);
  return lines.length ? lines.join('\n') : '(no data flow between the selected cells)';
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

// [model_1 generate]~ -> gnn_title_1 (code-documentation model reading code structure)
export async function generateGnnTitle(selectedCode: { cellId: string; code: string }[], relevance: CellRelevance): Promise<string> {
  const prompt = [
    'Code cells (in notebook order):',
    ...selectedCode.map((c, i) => `--- cell ${i + 1} ---\n${c.code}`),
    '',
    'Data-flow graph between these cells:',
    flowSummary(relevance, selectedCode.map((c) => c.cellId)),
    '',
    'Return the documentation summary as {"title": "..."}.',
  ].join('\n');
  return withRetry(async () => {
    const out = await callModel<{ title: string }>({
      role: 'model_1',
      system:
        'You are a code documentation generator. You read source code and its data-flow structure and write the one-line summary that would open its docstring. ' +
        'Write a single noun phrase or imperative phrase of 3 to 9 words describing what the code does (e.g. "Train random forest on cleaned features"). No trailing period, no quotes, no markdown.',
      prompt,
      schema: TITLE_SCHEMA,
    });
    return validateTitle(out.title);
  });
}

// [model_2 generate]~ -> t5_title_1 (text-to-text title generation)
export async function generateT5Title(
  selectedCode: { code: string }[],
  markdownTitle: string,
  settings: SlideSettings,
): Promise<string> {
  const prompt = [
    `topic: ${settings.topic.trim() || '(none)'}`,
    `notebook heading: ${markdownTitle || '(none)'}`,
    'code:',
    selectedCode.map((c) => c.code).join('\n\n'),
  ].join('\n');
  return withRetry(async () => {
    const out = await callModel<{ title: string }>({
      role: 'model_2',
      system:
        'You are a text-to-text model fine-tuned to turn data science notebook code into presentation slide titles. ' +
        'Given the topic, an optional notebook heading and the code, output one slide title in Title Case, at most 8 words, ' +
        'that tells an audience what this step of the analysis shows. If a topic is given, the title must relate to it. No trailing period, no quotes.',
      prompt,
      schema: TITLE_SCHEMA,
    });
    return validateTitle(out.title);
  });
}

const BULLET_SCHEMA = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: { groupId: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } },
        required: ['groupId', 'bullets'],
        additionalProperties: false,
      },
    },
  },
  required: ['groups'],
  additionalProperties: false,
};

const MAX_BULLET_WORDS = 22;
export function validateBullets(raw: unknown, groups: CodeGroup[]): BulletGroup[] {
  const r = raw as { groups?: { groupId?: unknown; bullets?: unknown }[] };
  if (!r || !Array.isArray(r.groups)) throw new Error('missing groups');
  return groups.map((g) => {
    const found = r.groups!.find((x) => x.groupId === g.id);
    if (!found || !Array.isArray(found.bullets)) throw new Error(`no bullets for ${g.id}`);
    const bullets = found.bullets
      .filter((b): b is string => typeof b === 'string')
      .map((b) => b.replace(/^\s*[-*•\d.)]+\s*/, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((b) => {
        const w = b.split(' ');
        return w.length > MAX_BULLET_WORDS ? w.slice(0, MAX_BULLET_WORDS).join(' ') + '…' : b;
      })
      .slice(0, g.bulletBudget);
    if (!bullets.length) throw new Error(`empty bullets for ${g.id}`);
    return { groupId: g.id, cellIds: g.cellIds, bullets };
  });
}

// [model_3 generate]~ -> bullet_points_1* (code documentation per code chunk)
export async function generateBulletPoints(groups: CodeGroup[], outputs: CellOutputRecord[]): Promise<BulletGroup[]> {
  const prompt = groups
    .map((g) => {
      const results = outputs
        .filter((o) => g.cellIds.includes(o.cellId) && o.output.kind === 'text' && o.output.text.length <= 400)
        .map((o) => (o.output.kind === 'text' ? o.output.text.trim() : ''));
      const visuals = outputs.filter((o) => g.cellIds.includes(o.cellId) && o.output.kind !== 'text').map((o) => o.output.kind);
      return [
        `### group ${g.id} (write exactly ${g.bulletBudget} bullet${g.bulletBudget > 1 ? 's' : ''})`,
        '```python',
        g.code,
        '```',
        results.length ? `printed results:\n${results.join('\n')}` : '',
        visuals.length ? `produces: ${visuals.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
  return withRetry(async () => {
    const out = await callModel<unknown>({
      role: 'model_3',
      system:
        'You are a code documentation model that writes presentation bullet points for chunks of data science code. ' +
        'For each group, write the requested number of bullet points. Each bullet is one plain-language sentence fragment (max 18 words) ' +
        'explaining what the code does or what it found, for an audience that does not read code. Quote concrete numbers from printed results when available. ' +
        'Do not mention variable names unless they are meaningful domain terms. No markdown. Return {"groups":[{"groupId":"g1","bullets":["..."]}]}.',
      prompt: prompt + '\n\nReturn bullets for every group id listed above.',
      schema: BULLET_SCHEMA,
    });
    return validateBullets(out, groups);
  });
}
