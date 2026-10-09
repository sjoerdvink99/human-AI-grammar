import { callModel } from './model';
import { unsupportedNumbers } from '../src/tools/numbers';

/**
 * The two [model modify]~ operations of the design. Each has its own prompt and is built only from
 * the representations in the preceding state (draft texts + the sketch context).
 * Outputs are validated: they may not contain numbers absent from the drafts. One retry with
 * feedback, then a deterministic fallback that is clearly flagged.
 */

export interface RefineDocumentationInput {
  chartTitle: string;
  sketchType: string;
  subject: string;
  draftTexts: string[];
}
export interface RefineDocumentationOutput {
  documentation: string;
  validated: boolean;
  warning?: string;
}

const DOC_SYSTEM = `You write documentation for a finding a data analyst marked on a chart by sketching on it.
You receive draft sentences generated from computed data facts. Rewrite them into ONE short, fluent
paragraph (2-4 sentences) that documents the finding. Rules:
- Use only the facts in the drafts. Do not add numbers, causes, speculation, or outside knowledge.
- Copy every number exactly as written in the drafts (same digits, same rounding).
- Lead with the most salient fact; merge redundant statements; drop nothing important.
- Plain prose, no markdown, no bullet points.`;

export async function refineDocumentation(input: RefineDocumentationInput): Promise<RefineDocumentationOutput> {
  const schema = {
    type: 'object',
    properties: { documentation: { type: 'string' } },
    required: ['documentation'],
  };
  const base = `Chart: ${input.chartTitle}
The analyst sketched a ${input.sketchType} over: ${input.subject}

Draft sentences:
${input.draftTexts.map((d, i) => `${i + 1}. ${d}`).join('\n')}`;

  let feedback = '';
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await callModel<{ documentation: string }>({
        system: DOC_SYSTEM,
        prompt: base + feedback,
        schema,
      });
      const text = (out.documentation ?? '').trim();
      if (!text) throw new Error('empty documentation');
      const bad = unsupportedNumbers(text, [...input.draftTexts, input.subject, input.chartTitle]);
      if (bad.length === 0) return { documentation: text, validated: true };
      lastError = `output contained numbers not in the drafts: ${bad.join(', ')}`;
      feedback = `\n\nYour previous answer contained numbers that are not in the drafts (${bad.join(', ')}). Use only the drafts' numbers, copied exactly.`;
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  return {
    documentation: input.draftTexts.join(' '),
    validated: false,
    warning: `Model output rejected (${lastError}); showing the template drafts instead.`,
  };
}

export interface RefineComparisonsInput {
  chartTitle: string;
  comparisonDrafts: string[];
}
export interface RefineComparisonsOutput {
  comparisonTexts: string[];
  validated: boolean[];
  warning?: string;
}

const CMP_SYSTEM = `You polish comparison statements about a selection an analyst sketched on a chart.
You receive a numbered list of draft comparison sentences. Return exactly one rewritten sentence per
draft, in the same order. Rules:
- Each sentence must keep the meaning and every number of its draft, copied exactly.
- Do not add numbers, explanations, causes, or outside knowledge.
- Make each sentence concise and natural; plain text, no markdown.`;

export async function refineComparisons(input: RefineComparisonsInput): Promise<RefineComparisonsOutput> {
  const n = input.comparisonDrafts.length;
  if (n === 0) return { comparisonTexts: [], validated: [] };
  const schema = {
    type: 'object',
    properties: {
      texts: { type: 'array', items: { type: 'string' }, minItems: n, maxItems: n },
    },
    required: ['texts'],
  };
  const prompt = `Chart: ${input.chartTitle}

Draft comparisons:
${input.comparisonDrafts.map((d, i) => `${i + 1}. ${d}`).join('\n')}`;

  try {
    const out = await callModel<{ texts: string[] }>({ system: CMP_SYSTEM, prompt, schema });
    if (!Array.isArray(out.texts) || out.texts.length !== n) throw new Error(`expected ${n} texts`);
    // Per-item validation; items that fail fall back to their own draft.
    const validated: boolean[] = [];
    const texts = out.texts.map((t, i) => {
      const ok =
        typeof t === 'string' &&
        t.trim().length > 0 &&
        unsupportedNumbers(t, [input.comparisonDrafts[i], input.chartTitle]).length === 0;
      validated.push(ok);
      return ok ? t.trim() : input.comparisonDrafts[i];
    });
    const rejected = validated.filter((v) => !v).length;
    return {
      comparisonTexts: texts,
      validated,
      warning: rejected ? `${rejected} model sentence(s) rejected and replaced by drafts.` : undefined,
    };
  } catch (e) {
    return {
      comparisonTexts: input.comparisonDrafts,
      validated: input.comparisonDrafts.map(() => false),
      warning: `Model call failed (${(e as Error).message}); showing the template drafts instead.`,
    };
  }
}
