// Process 1 (interests) and process 2 (writing and question style). model_7 = onboarding assistant.
import { callModel } from '../llm.ts';
import type { LabeledText } from '../../shared/types.ts';

const SYSTEM_7 =
  'You are the onboarding assistant of a travel-journal app worn while travelling. ' +
  'A first-person camera watches the trip and captures moments that match the traveller\'s interests; ' +
  'later the app asks about each moment and writes a travel blog in the traveller\'s style.';

const clean = (s: unknown) => (typeof s === 'string' ? s.trim() : '');
const uniq = (xs: string[]) => [...new Map(xs.filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];

// P1 — (travel_preferences_1) -> [model_7 generate]~ -> (interest_questions_1)*
export async function model7GenerateInterestQuestions(travelPreferences: string): Promise<string[]> {
  if (!travelPreferences.trim()) throw new Error('Describe your trip and preferences first.');
  const out = await callModel<{ questions: string[] }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `The traveller described their trip and preferences:\n"""${travelPreferences}"""\n\n` +
      'Write 4 short follow-up questions that will reveal what they find interesting to see and capture on this trip ' +
      '(subjects, places, activities, details). Questions must be specific to what they wrote and answerable in one or two sentences.',
    schema: {
      type: 'object',
      properties: { questions: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 5 } },
      required: ['questions'],
    },
  });
  const qs = uniq((out.questions ?? []).map(clean)).slice(0, 5);
  if (qs.length < 1) throw new Error('model_7 returned no questions');
  return qs;
}

// P1 — (interest_answers_1) -> [model_7 generate]~ -> (interest_options_1: artifact categorical)*
export async function model7GenerateInterestOptions(interestAnswers: string): Promise<string[]> {
  if (!interestAnswers.trim()) throw new Error('Answer at least one question first.');
  const out = await callModel<{ options: string[] }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `The traveller answered questions about their interests:\n"""${interestAnswers}"""\n\n` +
      'Propose 10 interest categories the camera can recognise visually (for example "street food", "gothic architecture", "street art", "wildlife"). ' +
      'Each category is 1–3 words, lowercase, concrete and visible in a photo, and grounded in the answers.',
    schema: {
      type: 'object',
      properties: { options: { type: 'array', items: { type: 'string' }, minItems: 6, maxItems: 12 } },
      required: ['options'],
    },
  });
  const opts = uniq((out.options ?? []).map((o) => clean(o).toLowerCase()).filter((o) => o.length <= 40)).slice(0, 12);
  if (opts.length < 1) throw new Error('model_7 returned no interest options');
  return opts;
}

// P2 — (style_preferences_1) -> [model_7 generate]~ -> (writing_examples_1)*
export async function model7GenerateWritingExamples(stylePreferences: string): Promise<LabeledText[]> {
  if (!stylePreferences.trim()) throw new Error('Describe how you like to write first.');
  const out = await callModel<{ examples: LabeledText[] }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `The traveller describes the writing they like:\n"""${stylePreferences}"""\n\n` +
      'Write 3 sample travel-blog paragraphs (60–90 words each) about the same invented moment — arriving at a busy market in the morning — ' +
      'each in a clearly different style that fits the description in a different way. Give each a 2–4 word style label.',
    schema: {
      type: 'object',
      properties: {
        examples: {
          type: 'array', minItems: 3, maxItems: 3,
          items: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['label', 'text'] },
        },
      },
      required: ['examples'],
    },
  });
  const ex = (out.examples ?? []).map((e) => ({ label: clean(e.label), text: clean(e.text) })).filter((e) => e.text);
  if (ex.length < 2) throw new Error('model_7 returned too few writing examples');
  return ex;
}

// P2 — (writing_choice_1) -> [model_7 translate]~ -> (writing_style_1)
export async function model7TranslateWritingStyle(choice: LabeledText): Promise<string> {
  const out = await callModel<{ style: string }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `The traveller chose this example as the way they want their travel blog written:\nStyle: ${choice.label}\n"""${choice.text}"""\n\n` +
      'Translate the example into a reusable writing-style guide of 4–6 short bullet points (voice, person, tense, sentence length, tone, use of detail and humour). ' +
      'Do not mention the market scene itself.',
    schema: { type: 'object', properties: { style: { type: 'string' } }, required: ['style'] },
  });
  const s = clean(out.style);
  if (!s) throw new Error('model_7 returned an empty writing style');
  return s;
}

// P2 — (writing_style_1) -> [model_7 generate]~ -> (writing_style_1) + (question_examples_1)*
export async function model7GenerateQuestionExamples(writingStyle: string): Promise<LabeledText[]> {
  const out = await callModel<{ examples: LabeledText[] }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `The traveller's writing style:\n"""${writingStyle}"""\n\n` +
      'After capturing a photo of a street musician playing by a fountain, the app will ask the traveller one question by voice to gather material for the blog. ' +
      'Write 3 example questions, each in a clearly different questioning style (for example about feelings, about sensory detail, about story and people), ' +
      'all compatible with the writing style. Give each a 2–4 word style label.',
    schema: {
      type: 'object',
      properties: {
        examples: {
          type: 'array', minItems: 3, maxItems: 3,
          items: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['label', 'text'] },
        },
      },
      required: ['examples'],
    },
  });
  const ex = (out.examples ?? []).map((e) => ({ label: clean(e.label), text: clean(e.text) })).filter((e) => e.text);
  if (ex.length < 2) throw new Error('model_7 returned too few question examples');
  return ex;
}

// P2 — (writing_style_1) + (question_choice_1) -> [model_7 translate]~ -> (writing_style_1) + (question_style_1)
export async function model7TranslateQuestionStyle(writingStyle: string, choice: LabeledText): Promise<string> {
  const out = await callModel<{ style: string }>({
    role: 'model_7',
    system: SYSTEM_7,
    prompt:
      `Writing style of the traveller:\n"""${writingStyle}"""\n\nThe traveller prefers questions like this one:\nStyle: ${choice.label}\n"${choice.text}"\n\n` +
      'Translate this into a reusable question-style guide of 3–5 short bullet points: what the questions focus on, their tone, length, and how personal they are. ' +
      'Do not mention the street musician.',
    schema: { type: 'object', properties: { style: { type: 'string' } }, required: ['style'] },
  });
  const s = clean(out.style);
  if (!s) throw new Error('model_7 returned an empty question style');
  return s;
}
