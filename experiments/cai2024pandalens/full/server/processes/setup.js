// Processes 1 and 2 — pre-trip configuration. All model steps are model_7.
import { callModelValidated } from '../model.js';
import { OBJECT_CLASSES, SOUND_CLASSES } from '../vocab.js';

const SYS7 = 'You are model_7, the setup assistant of a smart-glasses travel-writing assistant. ' +
  'You help a traveller configure the assistant before their trip. Answer only with the requested JSON.';

const strArr = { type: 'array', items: { type: 'string' } };

// ---------- process 1: Configure personal interests ----------

/** (travel_preferences_1) -> [model_7 generate]~ -> (interest_questions_1)* */
export async function generateInterestQuestions(travel_preferences) {
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `The traveller describes their travel preferences:\n"""${travel_preferences}"""\n\n` +
      'Write a short questionnaire (5 questions) that uncovers which concrete things they like to notice while travelling ' +
      '(sights, objects, food, sounds, atmospheres). Questions should be personal, open, and one sentence each.',
    schema: { type: 'object', properties: { questions: strArr }, required: ['questions'] },
  }, (r) => (Array.isArray(r.questions) && r.questions.length >= 3 ? null : 'need at least 3 questions'));
  return r.questions.slice(0, 6);
}

/** (interest_answers_1) -> [model_7 generate]~ -> (interest_options_1: artifact categorical)* */
export async function generateInterestOptions(interest_answers) {
  const qa = interest_answers.map((a, i) => `Q${i + 1}: ${a.question}\nA${i + 1}: ${a.answer}`).join('\n');
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `Questionnaire answers:\n${qa}\n\n` +
      'Propose which visual objects and which ambient sound categories the glasses should watch for to detect moments this traveller will find interesting. ' +
      `Pick 6–12 objects ONLY from: ${OBJECT_CLASSES.join(', ')}.\n` +
      `Pick 3–6 sounds ONLY from: ${SOUND_CLASSES.join(', ')}.\n` +
      'Order each list from most to least relevant.',
    schema: { type: 'object', properties: { objects: strArr, sounds: strArr }, required: ['objects', 'sounds'] },
  }, (r) => {
    const badO = (r.objects || []).filter((o) => !OBJECT_CLASSES.includes(o));
    const badS = (r.sounds || []).filter((s) => !SOUND_CLASSES.includes(s));
    return badO.length || badS.length ? `not in vocabulary: ${[...badO, ...badS].join(', ')}` : null;
  });
  // Enforce the constraint where the representation is produced.
  return {
    objects: [...new Set(r.objects)].filter((o) => OBJECT_CLASSES.includes(o)),
    sounds: [...new Set(r.sounds)].filter((s) => SOUND_CLASSES.includes(s)),
  };
}

// ---------- process 2: Configure writing and question styles ----------

const examplesSchema = {
  type: 'object',
  properties: { examples: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, text: { type: 'string' } }, required: ['name', 'text'] } } },
  required: ['examples'],
};
const validExamples = (r) => (Array.isArray(r.examples) && r.examples.length >= 3 && r.examples.every((e) => e.name && e.text) ? null : 'need >=3 examples with name and text');

/** (style_preferences_1) -> [model_7 generate]~ -> (writing_examples_1)* */
export async function generateWritingExamples(style_preferences) {
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `The traveller's general wishes for writing style:\n"""${style_preferences || '(none given)'}"""\n\n` +
      'Write 4 short sample travel-blog passages (60–90 words each) about the SAME moment — e.g. finding a small bakery in an old town at morning — ' +
      'each in a clearly different writing style informed by the wishes above. Give each style a short name (2–4 words).',
    schema: examplesSchema,
  }, validExamples);
  return r.examples.slice(0, 5);
}

/** (writing_choice_1) -> [model_7 translate]~ -> (writing_style_1) */
export async function translateWritingChoice(choice) {
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `The traveller chose this sample as their preferred blog writing style:\nStyle: ${choice.name}\nSample: """${choice.text}"""\n\n` +
      'Turn this choice into a personalized instruction (3–6 sentences, second person, addressed to a writer model) describing tone, voice, sentence length, ' +
      'use of sensory detail, humour, structure and length preferences, so another model can write their blog in this style.',
    schema: { type: 'object', properties: { instruction: { type: 'string' } }, required: ['instruction'] },
  }, (r) => (r.instruction?.length > 20 ? null : 'instruction too short'));
  return r.instruction;
}

/** (writing_style_1) -> [model_7 generate]~ -> (question_examples_1)* */
export async function generateQuestionExamples(writing_style) {
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `The glasses will ask the traveller short follow-up questions about moments they capture, to collect material for the blog.\n` +
      `The traveller's chosen blog writing style: """${writing_style}"""\n\n` +
      'Write 4 sample question styles. For each, give a short name and an example of 2 questions it would ask about a photo of a street musician ' +
      '(as "text", the two questions on separate lines). Make the styles clearly different (e.g. sensory, reflective, factual, playful).',
    schema: examplesSchema,
  }, validExamples);
  return r.examples.slice(0, 5);
}

/** (question_choice_1) -> [model_7 translate]~ -> (question_style_1) */
export async function translateQuestionChoice(choice, writing_style) {
  const r = await callModelValidated({
    actor: 'model_7', system: SYS7,
    prompt: `The traveller chose this question style:\nStyle: ${choice.name}\nExample questions: """${choice.text}"""\n` +
      `Their blog writing style (for context): """${writing_style}"""\n\n` +
      'Turn this into a personalized instruction (2–4 sentences, addressed to a model) for how to ask follow-up questions about captured travel moments: ' +
      'focus, tone, and length. Questions are shown on a small glasses display and answered aloud, so they must stay short.',
    schema: { type: 'object', properties: { instruction: { type: 'string' } }, required: ['instruction'] },
  }, (r) => (r.instruction?.length > 20 ? null : 'instruction too short'));
  return r.instruction;
}
