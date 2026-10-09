import { cosine } from "./vec";

/**
 * [tool compose] evaluation_keywords* -> evaluation_texts*
 * Two opposing keywords; when only one is given the system supplies its negation.
 */
export function buildEvaluationTexts(positive: string, negative?: string | null) {
  const pos = positive.trim();
  if (!pos) throw new Error("A positive evaluation keyword is required");
  const neg = negative && negative.trim() ? negative.trim() : `not ${pos}`;
  return {
    keywords: [pos, neg] as [string, string],
    texts: [`an image that is ${pos}`, `an image that is ${neg}`] as [string, string],
  };
}

/**
 * [tool evaluate] image_features* + evaluation_text_features* -> image_ratings*
 * Cosine similarity to each text, softmax over the two (CLIP-style logit scale).
 * Rating = probability of the positive text, in [0, 1].
 */
export function rateImages(
  features: Record<string, number[]>,
  textFeatures: [number[], number[]],
  logitScale = 20,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, f] of Object.entries(features)) {
    const a = logitScale * cosine(f, textFeatures[0]);
    const b = logitScale * cosine(f, textFeatures[1]);
    const m = Math.max(a, b);
    const ea = Math.exp(a - m), eb = Math.exp(b - m);
    out[id] = ea / (ea + eb);
  }
  return out;
}

/** [tool translate] image_ratings* -> rating_distribution (histogram bins over [0,1]). */
export function ratingHistogram(ratings: number[], bins = 20) {
  const counts = new Array(bins).fill(0);
  for (const r of ratings) counts[Math.min(bins - 1, Math.floor(r * bins))]++;
  return counts.map((count, i) => ({ x0: i / bins, x1: (i + 1) / bins, count }));
}

/**
 * [tool select] rating_range (per criterion) + image_ratings* -> filtered_images*
 * Intersection over all criteria that have a brushed range.
 */
export function filterByRanges(
  ids: string[],
  criteria: { ratings: Record<string, number>; range: [number, number] | null }[],
): string[] {
  return ids.filter((id) =>
    criteria.every((c) => {
      if (!c.range) return true;
      const r = c.ratings[id];
      return r !== undefined && r >= c.range[0] && r <= c.range[1];
    }),
  );
}
