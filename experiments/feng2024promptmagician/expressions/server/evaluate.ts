// Process 2: evaluation_keywords → evaluation_texts → evaluation_text_features → image_ratings.
import type { EvaluationResult, Exploration } from '../shared/types.js';
import { embedTexts } from './embed.js';
import { dbMean } from './db.js';
import { cosine } from './analysis.js';

// [tool compose] → evaluation_texts_1*
export function composeEvaluationTexts(keywords: string[]): string[] {
  return keywords.map((k) => k.trim()).filter(Boolean).map((k) => `an image that is ${k}`);
}

export async function evaluateImages(ex: Exploration, keywords: string[]): Promise<EvaluationResult> {
  const evaluationTexts = composeEvaluationTexts(keywords);
  if (!evaluationTexts.length) throw new Error('no evaluation keywords');
  // [model_2 translate] → evaluation_text_features_1*
  const textFeatures = await embedTexts(evaluationTexts);
  // [tool evaluate] → image_ratings_1*: mean cosine similarity between each image and the texts
  const mean = dbMean();
  const ratings: Record<string, number> = {};
  for (const [id, f] of Object.entries(ex.imageFeatures)) {
    ratings[id] = textFeatures.reduce((s, t) => s + cosine(f, t, mean), 0) / textFeatures.length;
  }
  return { evaluationTexts, ratings };
}
