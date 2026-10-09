import type { CatalogModel } from '../src/types.ts';

/** model_catalog_1: the models a designer can choose from. `behaviour` is server-only prompt text. */
export interface CatalogEntry extends CatalogModel {
  behaviour: string;
}

export const CATALOG: CatalogEntry[] = [
  {
    id: 'sentiment',
    name: 'Sentiment Classifier',
    task: 'Text classification',
    description: 'Classifies the sentiment of a piece of text and reports a confidence score.',
    inputs: [{ slot: 'text', description: 'Text to classify (e.g. a review or message)' }],
    outputs: [
      { name: 'sentiment', type: 'enum', values: ['positive', 'neutral', 'negative'], description: 'Predicted sentiment' },
      { name: 'confidence', type: 'number', description: 'Probability of the predicted class, 0–1' },
    ],
    behaviour:
      'You are a compact three-class sentiment classifier. Sarcasm, mixed feelings and very short texts are hard for you; reflect that in lower confidence or occasional mistakes as a real classifier would.',
  },
  {
    id: 'intent',
    name: 'Intent Detector',
    task: 'Text classification',
    description: 'Detects the intent behind a customer message.',
    inputs: [{ slot: 'message', description: 'A customer message' }],
    outputs: [
      {
        name: 'intent',
        type: 'enum',
        values: ['question', 'complaint', 'purchase', 'cancellation', 'feedback', 'other'],
        description: 'Predicted intent',
      },
      { name: 'confidence', type: 'number', description: 'Probability of the predicted intent, 0–1' },
    ],
    behaviour:
      'You are an intent classifier trained on customer-support logs. Ambiguous or multi-intent messages get lower confidence.',
  },
  {
    id: 'recommender',
    name: 'Product Recommender',
    task: 'Recommendation',
    description: 'Recommends one product from a general online store for a user profile, with a short reason.',
    inputs: [
      { slot: 'profile', description: 'Short description of the user' },
      { slot: 'interests', description: 'User interests (comma separated)' },
    ],
    outputs: [
      { name: 'recommendation', type: 'text', description: 'Name of the recommended product' },
      { name: 'reason', type: 'text', description: 'One-sentence explanation shown to the user' },
      { name: 'confidence', type: 'number', description: 'Estimated relevance, 0–1' },
    ],
    behaviour:
      'You are a collaborative-filtering style recommender. Product names can be long like real catalogue titles. When the profile is sparse, confidence is low and recommendations are generic best-sellers.',
  },
  {
    id: 'summarizer',
    name: 'Text Summarizer',
    task: 'Generation',
    description: 'Produces an abstractive summary of a text.',
    inputs: [{ slot: 'text', description: 'Text to summarize' }],
    outputs: [{ name: 'summary', type: 'text', description: 'Summary of the text, length varies with the input' }],
    behaviour:
      'You are an abstractive summarization model. Summary length roughly scales with input length; you sometimes miss nuance.',
  },
  {
    id: 'smart_reply',
    name: 'Smart Reply',
    task: 'Generation',
    description: 'Suggests three short replies to a message.',
    inputs: [{ slot: 'message', description: 'Incoming message' }],
    outputs: [
      { name: 'reply_1', type: 'text', description: 'First suggested reply' },
      { name: 'reply_2', type: 'text', description: 'Second suggested reply' },
      { name: 'reply_3', type: 'text', description: 'Third suggested reply' },
    ],
    behaviour: 'You are a smart-reply model like those in email clients. Replies are short (2–8 words) and generic.',
  },
  {
    id: 'topic_tagger',
    name: 'Topic Tagger',
    task: 'Multi-label classification',
    description: 'Assigns up to four topic tags to a text.',
    inputs: [{ slot: 'text', description: 'Text to tag' }],
    outputs: [
      { name: 'topics', type: 'list', maxItems: 4, description: 'Topic tags, most relevant first' },
      { name: 'confidence', type: 'number', description: 'Confidence of the top tag, 0–1' },
    ],
    behaviour: 'You are a multi-label topic tagger with a broad general-purpose taxonomy of short lowercase tags.',
  },
];

export function publicCatalog(): CatalogModel[] {
  return CATALOG.map(({ behaviour: _b, ...rest }) => rest);
}
