// Process 2 (Recommend related keywords): model_2 expand~.
import { callModel } from './model.ts';
import { cleanKeywords } from './validate.ts';

export async function model2Recommend(basis: string[], existing: string[]): Promise<string[]> {
  const prompt =
    'A graphic designer collected these keywords on a mood board:\n' +
    basis.map((k) => `- ${k}`).join('\n') +
    '\n\nSuggest 8 related keywords that could expand their ideation: a mix of closely related motifs, associated concepts, ' +
    'contrasting or surprising-but-relevant ideas, and stylistic directions. Do not repeat any of these existing keywords: ' +
    existing.join(', ');
  return callModel(
    {
      role: 'model_2',
      prompt,
      schema: { type: 'object', properties: { keywords: { type: 'array', items: { type: 'string' } } }, required: ['keywords'] },
    },
    (raw) => {
      const kws = cleanKeywords(raw.keywords, existing).slice(0, 10);
      if (kws.length < 3) throw new Error('model_2: too few recommendations');
      return kws;
    },
  );
}
