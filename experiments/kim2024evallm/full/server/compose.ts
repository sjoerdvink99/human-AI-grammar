// tool_1 compose — deterministic prompt construction from the representations in the preceding state.
import type { ComposedPrompt, Criterion, PromptTemplate } from '../shared/types';

export const INPUT_PLACEHOLDER = '{{input}}';

/** generation_prompts / experiment_generation_prompts: one per prompt template × input. */
export function composeGenerationPrompt(template: PromptTemplate, input: string): ComposedPrompt {
  const user = template.text.includes(INPUT_PLACEHOLDER)
    ? template.text.split(INPUT_PLACEHOLDER).join(input)
    : `${template.text}\n\n${input}`;
  return {
    system: 'You are the language model being tested. Follow the user prompt exactly and output only the response it asks for, with no preamble or commentary about yourself.',
    user,
  };
}

/**
 * evaluation_prompts / validation_prompts / experiment_evaluation_prompts / uploaded_evaluation_prompts:
 * one per output pair × trial, covering every criterion.
 * `swap` presents the outputs in reversed order (used on odd trials to counter position bias);
 * the caller maps the verdicts back.
 */
export function composeEvaluationPrompt(args: {
  task: string;
  input: string;
  outputA: string;
  outputB: string;
  criteria: Criterion[];
  swap: boolean;
}): ComposedPrompt {
  const [first, second] = args.swap ? [args.outputB, args.outputA] : [args.outputA, args.outputB];
  const criteriaText = args.criteria
    .map((c) => `- id: ${c.id}\n  name: ${c.name}\n  description: ${c.description}`)
    .join('\n');
  return {
    system: [
      'You are a meticulous, impartial evaluator comparing two outputs produced for the same task and input.',
      'Judge each criterion independently and only by its description. Ignore output order and length unless a criterion concerns them.',
      'For every criterion: write a short comparative explanation that refers to both outputs, give each output an integer score from 1 (very poor) to 10 (excellent),',
      'and quote evidence: copy short fragments VERBATIM (exact characters, no paraphrase, no ellipses) from each output that support your judgment.',
      'Use an empty evidence list if nothing in that output is relevant. Scores may be equal when the outputs are equally good on the criterion.',
    ].join(' '),
    user: [
      `## Task\n${args.task || '(no task description given)'}`,
      `## Input\n${args.input}`,
      `## Output 1\n<output_1>\n${first}\n</output_1>`,
      `## Output 2\n<output_2>\n${second}\n</output_2>`,
      `## Criteria\n${criteriaText}`,
      'Return one result per criterion, using the criterion id exactly.',
    ].join('\n\n'),
  };
}

export const EVALUATION_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterionId: { type: 'string' },
          explanation: { type: 'string' },
          evidenceOutput1: { type: 'array', items: { type: 'string' } },
          evidenceOutput2: { type: 'array', items: { type: 'string' } },
          scoreOutput1: { type: 'integer', minimum: 1, maximum: 10 },
          scoreOutput2: { type: 'integer', minimum: 1, maximum: 10 },
        },
        required: ['criterionId', 'explanation', 'evidenceOutput1', 'evidenceOutput2', 'scoreOutput1', 'scoreOutput2'],
      },
    },
  },
  required: ['results'],
};

/** review_prompts: the criteria review request for model_2. */
export function composeReviewPrompt(task: string, criteria: Criterion[]): ComposedPrompt {
  return {
    system: [
      'You review evaluation criteria that will be used by an automatic evaluator to compare LLM outputs.',
      'Check each criterion for (1) clarity and relevance to the task, (2) redundancy with other criteria, and (3) excessive breadth (covering several distinct qualities).',
      'Suggest only changes that are clearly worthwhile:',
      '"refine" rewrites one unclear or irrelevant criterion (one target, one proposed criterion);',
      '"merge" combines two or more redundant criteria (several targets, one proposed criterion);',
      '"split" divides one overly broad criterion (one target, two or more proposed criteria).',
      'Proposed descriptions should be one or two sentences describing the quality an output should have. Return an empty list if the criteria are already good.',
    ].join(' '),
    user: [
      `## Task\n${task || '(no task description given)'}`,
      `## Criteria\n${criteria.map((c) => `- id: ${c.id}\n  name: ${c.name}\n  description: ${c.description}`).join('\n')}`,
      'Use the criterion ids exactly in targetIds.',
    ].join('\n\n'),
  };
}

export const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['refine', 'merge', 'split'] },
          targetIds: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string' },
          proposed: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, description: { type: 'string' } },
              required: ['name', 'description'],
            },
          },
        },
        required: ['kind', 'targetIds', 'reason', 'proposed'],
      },
    },
  },
  required: ['suggestions'],
};
