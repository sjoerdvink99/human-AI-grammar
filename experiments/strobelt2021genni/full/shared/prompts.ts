// Prompts and output schemas for the two model roles. Shared so the exported code (process 7)
// uses exactly the prompt the application uses.

import { filledFields, type Row } from './dataset.ts';
import { stateLegend, type StateId } from './states.ts';
import type { Segment } from './types.ts';

const recordText = (row: Row) => filledFields(row).map(([k, v]) => `${k}: ${v}`).join('\n');

export const SEGMENTS_SCHEMA = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, state: { type: 'integer' } },
        required: ['text', 'state'],
      },
    },
  },
  required: ['segments'],
};

export const BATCH_SCHEMA = {
  type: 'object',
  properties: {
    outputs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { index: { type: 'integer' }, segments: SEGMENTS_SCHEMA.properties.segments },
        required: ['index', 'segments'],
      },
    },
  },
  required: ['outputs'],
};

export const ASSIGN_SCHEMA = {
  type: 'object',
  properties: { states: { type: 'array', items: { type: 'integer' } } },
  required: ['states'],
};

const MODEL1_ROLE = `You are a data-to-text generator with explicit control states.
You describe a restaurant record in fluent English and segment your description into short phrases,
labelling every phrase with exactly one control state from this inventory:
${stateLegend()}
Rules: concatenating the segment texts with single spaces must give the full description.
Only mention facts present in the record. Do not invent values.`;

export interface Constraint {
  regex: string;
  paths: StateId[][];
}

function constraintBlock(c: Constraint | null): string {
  if (!c) return 'There are no constraints on the order of control states.';
  return `The sequence of control states of your segments (consecutive segments with the same state count once)
MUST match this regular expression over state ids: ${c.regex}
Allowed sequences include (choose one that fits the record):
${c.paths.map((p) => '  ' + p.join(' ')).join('\n')}`;
}

/** model_1 generate: free or constrained description of one record, optionally continuing a beam path. */
export function generatePrompt(input: Row, c: Constraint | null, cont?: { prefix: Segment[]; state: StateId; token: string }): string {
  let p = `${MODEL1_ROLE}\n\nRecord:\n${recordText(input)}\n\n${constraintBlock(c)}\n`;
  if (cont) {
    p += `\nContinue an existing partial description. Your segments MUST begin with exactly these segments, unchanged:
${JSON.stringify(cont.prefix)}
The very next segment after them MUST have state ${cont.state} (a candidate first word is "${cont.token}", but phrase it so the sentence stays grammatical).
Then finish the description naturally, covering the remaining facts of the record.\n`;
  }
  return p + '\nReturn JSON {"segments": [{"text": ..., "state": ...}, ...]}.';
}

export function batchPrompt(inputs: Row[], c: Constraint | null): string {
  const recs = inputs.map((r, i) => `#${i}\n${recordText(r)}`).join('\n\n');
  return `${MODEL1_ROLE}\n\n${constraintBlock(c)}\n\nWrite one description for each of these records:\n\n${recs}\n
Return JSON {"outputs": [{"index": <record number>, "segments": [{"text": ..., "state": ...}]}]} with one entry per record.`;
}

/** model_2 assign: infer a control state for every word of a user-written description. */
export function assignPrompt(input: Row, tokens: string[]): string {
  return `You are an inference network that labels each word of a restaurant description with a control state.
Control states:
${stateLegend()}

Record the description talks about:
${recordText(input)}

Words (index: word):
${tokens.map((t, i) => `${i}: ${t}`).join('\n')}

Return JSON {"states": [...]} with exactly ${tokens.length} integers, one control state id per word, in order.
Words that belong to the same phrase should share a state.`;
}
