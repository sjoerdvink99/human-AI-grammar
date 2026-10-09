import type { Codebook, Dataset } from "../shared/types";

const reviews: [string, string][] = [
  ["The battery lasts two full days and charging is quick. Very happy with it.", "positive"],
  ["Stopped working after a week. Support never answered my emails.", "negative"],
  ["It does what the box says. Nothing more, nothing less.", "neutral"],
  ["Gorgeous screen, but the speakers are tinny and the battery drains fast.", "mixed"],
  ["Arrived on time, packaging was fine.", "neutral"],
  ["Best headphones I have owned. Noise cancelling is superb on flights.", "positive"],
  ["The strap broke on day one and the replacement took a month to arrive.", "negative"],
  ["Setup was confusing, yet once running the camera quality is excellent.", "mixed"],
  ["Cheap plastic feel. Returned it the same day.", "negative"],
  ["Exactly as described, works with my laptop without drivers.", "positive"],
  ["Charging cable is short. Otherwise the keyboard is fine.", "mixed"],
  ["I use it every morning for coffee; it heats water fast and is quiet.", "positive"],
  ["The app crashes constantly and the device loses connection.", "negative"],
  ["Medium size fits as expected. Colour matches the photos.", "neutral"],
  ["Customer support replaced my faulty unit within two days. Impressed.", "positive"],
  ["Battery swelled after three months. Dangerous and disappointing.", "negative"],
  ["Sound is great for the price but the bluetooth range is poor.", "mixed"],
  ["Ordered blue, received grey. Product itself works.", "mixed"],
  ["Lightweight, folds small, perfect for travel.", "positive"],
  ["The manual is in German only.", "neutral"],
  ["Screen scratched within days even with careful use.", "negative"],
  ["Does the job. I have no strong feelings about it.", "neutral"],
  ["Fast shipping and the camera takes stunning low light photos.", "positive"],
  ["Overpriced for what you get, though the build quality is solid.", "mixed"],
];

export const SAMPLE_DATASET: Dataset = {
  columns: ["review", "reference"],
  rows: reviews.map(([review, reference]) => ({ review, reference })),
};

export const SAMPLE_CODEBOOK: Codebook = {
  task: "Classify the overall sentiment the customer expresses about the product in this review.",
  textColumn: "review",
  goldColumn: "reference",
  labels: [
    { name: "positive", definition: "The customer is satisfied overall; praise dominates." },
    { name: "negative", definition: "The customer is dissatisfied overall; complaints dominate." },
    { name: "mixed", definition: "Clear praise and clear complaints of similar weight." },
    { name: "neutral", definition: "Factual or indifferent; no clear evaluation." },
  ],
};
