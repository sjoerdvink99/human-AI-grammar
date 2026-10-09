// model_catalog and the [model evaluate] step of process 1.
import { callModel } from './llm.js';

/** model_catalog: the machine learning models available to run */
export const MODEL_CATALOG = [
  {
    id: 'spam-filter',
    name: 'Email spam filter',
    task: 'Decide whether an email is unsolicited spam / phishing or a legitimate message.',
    inputs: [
      { name: 'subject', description: 'Email subject line' },
      { name: 'body', description: 'Email body text' },
    ],
    classes: ['spam', 'not_spam'],
    positiveClass: 'spam',
  },
  {
    id: 'complaint-detector',
    name: 'Customer complaint detector',
    task: 'Decide whether a customer message is a complaint that needs follow-up by the support team.',
    inputs: [{ name: 'text', description: 'Customer message or product review' }],
    classes: ['complaint', 'no_complaint'],
    positiveClass: 'complaint',
  },
  {
    id: 'sentiment',
    name: 'Sentiment classifier',
    task: 'Classify the overall sentiment of a short text.',
    inputs: [{ name: 'text', description: 'Any short text' }],
    classes: ['positive', 'neutral', 'negative'],
    positiveClass: 'negative',
  },
  {
    id: 'toxicity',
    name: 'Toxic comment moderator',
    task: 'Decide whether a user comment is toxic (insulting, harassing, hateful) and should be hidden.',
    inputs: [{ name: 'comment', description: 'User-written comment' }],
    classes: ['toxic', 'ok'],
    positiveClass: 'toxic',
  },
];

export const OUTPUT_COLUMNS = ['prediction', 'confidence', 'explanation'];
const BATCH = 10;
const PARALLEL = 3;

export function buildPrompt(spec, batch) {
  const lines = batch.map(({ index, inputs }) => JSON.stringify({ index, ...inputs }));
  return [
    `You are simulating a deployed machine-learning classifier called "${spec.name}".`,
    `Task: ${spec.task}`,
    `Inputs per example: ${spec.inputs.map(i => `${i.name} (${i.description})`).join('; ')}.`,
    `Allowed predictions: ${spec.classes.join(', ')}.`,
    'Behave like a realistic production classifier: judge only from the inputs, give a calibrated confidence',
    'between 0 and 1 for the predicted class (lower for ambiguous, short, sarcastic, or unusual inputs),',
    'and a one-sentence explanation naming the input cues that drove the prediction.',
    'Return one result for every example, with the same index.',
    '',
    'Examples (JSON lines):',
    ...lines,
  ].join('\n');
}

export function outputSchema(spec) {
  return {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer' },
            prediction: { type: 'string', enum: spec.classes },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            explanation: { type: 'string' },
          },
          required: ['index', 'prediction', 'confidence', 'explanation'],
        },
      },
    },
    required: ['results'],
  };
}

/** Validate and normalise model output for one batch. Throws when unusable. */
export function validateResults(spec, batch, raw) {
  const list = Array.isArray(raw) ? raw : raw?.results;
  if (!Array.isArray(list)) throw new Error('Model output has no results array');
  const byIndex = new Map(list.map(r => [Number(r.index), r]));
  return batch.map(({ index }) => {
    const r = byIndex.get(index);
    if (!r) throw new Error(`Model output is missing example ${index}`);
    const prediction = String(r.prediction ?? '').trim();
    if (!spec.classes.includes(prediction)) throw new Error(`Invalid prediction "${prediction}" for example ${index}`);
    let confidence = Number(r.confidence);
    if (!Number.isFinite(confidence)) throw new Error(`Invalid confidence for example ${index}`);
    if (confidence > 1 && confidence <= 100) confidence /= 100;
    confidence = Math.min(1, Math.max(0, Math.round(confidence * 100) / 100));
    return { index, prediction, confidence, explanation: String(r.explanation ?? '').trim() };
  });
}

/**
 * [model evaluate]: run the chosen model over the mapped inputs of each row.
 * @param {string} modelId model_choice
 * @param {{index:number, inputs:Record<string,string>}[]} examples rows reduced to the input_mapping
 */
export async function runModel(modelId, examples, call = callModel) {
  const spec = MODEL_CATALOG.find(m => m.id === modelId);
  if (!spec) throw new Error(`Unknown model ${modelId}`);
  for (const ex of examples) {
    for (const inp of spec.inputs) if (!(inp.name in ex.inputs)) throw new Error(`Example ${ex.index} lacks input ${inp.name}`);
  }
  const batches = [];
  for (let i = 0; i < examples.length; i += BATCH) batches.push(examples.slice(i, i + BATCH));
  const results = [];
  let next = 0;
  async function worker() {
    while (next < batches.length) {
      const batch = batches[next++];
      let lastErr;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await call(buildPrompt(spec, batch), { schema: outputSchema(spec) });
          results.push(...validateResults(spec, batch, raw));
          lastErr = null;
          break;
        } catch (e) { lastErr = e; }
      }
      if (lastErr) throw lastErr;
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker));
  return results.sort((a, b) => a.index - b.index);
}
