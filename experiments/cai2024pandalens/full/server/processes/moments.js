// Processes 5 and 6 — analyze, summarize, and enrich a captured moment.
import path from 'node:path';
import { callModelValidated } from '../model.js';
import { classifyAmbientCategory } from './capture.js';
import { getState, save, PHOTO_DIR } from '../state.js';

export const MAX_QUESTIONS = 2;

/** (photo_1) -> [tool_2 extract] -> (photo_labels_1: label record)* + (ocr_text_1)
 *  tool_2 is an "image labeling and OCR API"; here a vision call through callModel stands in for the cloud API. */
export async function labelAndOcr(photoPath) {
  const r = await callModelValidated({
    actor: 'tool_2',
    system: 'You are an image labeling and OCR API. Return labels with confidence scores and all legible text verbatim. Output JSON only.',
    prompt: 'Return up to 10 object/scene labels (lowercase nouns) with scores in [0,1], and the verbatim text visible on signs, menus, or writing (empty string if none).',
    images: [photoPath],
    schema: {
      type: 'object',
      properties: {
        labels: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, score: { type: 'number' } }, required: ['name', 'score'] } },
        ocr_text: { type: 'string' },
      },
      required: ['labels', 'ocr_text'],
    },
  }, (r) => (Array.isArray(r.labels) ? null : 'labels must be an array'));
  return { photo_labels: r.labels.slice(0, 10), ocr_text: r.ocr_text || '' };
}

/** (photo_1) -> [model_5 generate]~ -> (photo_caption_1) */
export async function captionPhoto(photoPath) {
  const r = await callModelValidated({
    actor: 'model_5',
    system: 'You are model_5, an image captioning model. Output JSON only.',
    prompt: 'Write one factual sentence (max 25 words) describing this photo taken through smart glasses.',
    images: [photoPath],
    schema: { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] },
  }, (r) => (r.caption?.trim() ? null : 'empty caption'));
  return r.caption.trim();
}

/** [tool_1 compose] -> (moment_context_1: artifact record) */
export function composeMomentContext({ voice_transcript, photo_labels, ocr_text, photo_caption, ambient_category, location, timestamp }) {
  return {
    time: new Date(timestamp).toISOString(),
    location: location || null,
    voice_transcript: voice_transcript || '',
    photo_caption,
    photo_labels: photo_labels.map((l) => l.name),
    ocr_text,
    ambient_category,
  };
}

/** (moment_context_1 + photo_1 + question_style_1 + moment_records_1*) -> [model_6 generate]~ -> (moment_summary_1 + question_1) */
export async function summarizeMoment(moment_context, photoPath, question_style, moment_records) {
  const earlier = moment_records.slice(-5).map((m) => `- ${m.summary}`).join('\n') || '(none yet)';
  const r = await callModelValidated({
    actor: 'model_6',
    system: 'You are model_6, the writing companion inside a traveller\'s smart glasses. You summarise captured moments and ask short personalised questions to collect material for their travel blog. Output JSON only.',
    prompt: `A new moment was captured. Context:\n${JSON.stringify(moment_context, null, 2)}\n\n` +
      `Earlier moments on this trip (avoid repeating questions about them):\n${earlier}\n\n` +
      `Question style to follow:\n"""${question_style || 'Ask a short, friendly, open question about what they experienced.'}"""\n\n` +
      'Write (1) a moment_summary: 1–3 sentences in first person ("I…") combining what the photo shows, what the traveller said, any text read, and the place/time; ' +
      'do not invent facts that are not supported by the context; and (2) one question (max 15 words) about this moment that would help them write about it later. ' +
      'Look at the photo as well.',
    images: [photoPath],
    schema: { type: 'object', properties: { moment_summary: { type: 'string' }, question: { type: 'string' } }, required: ['moment_summary', 'question'] },
  }, (r) => (r.moment_summary?.trim() && r.question?.trim() ? null : 'summary and question required'));
  return { moment_summary: r.moment_summary.trim(), question: r.question.trim() };
}

/** Process 5 end-to-end. voice_transcript comes from model_4 (speech recognition, in the browser). */
export async function analyzeAndSaveMoment({ photoId, voice_transcript, ambient_audio, location, timestamp, origin }) {
  const st = getState();
  const photoPath = path.join(PHOTO_DIR, `${photoId}.jpg`);
  const [{ photo_labels, ocr_text }, photo_caption, ambient_category] = await Promise.all([
    labelAndOcr(photoPath),                    // tool_2 extract
    captionPhoto(photoPath),                   // model_5 generate
    classifyAmbientCategory(ambient_audio),    // model_3 assign
  ]);
  const moment_context = composeMomentContext({ voice_transcript, photo_labels, ocr_text, photo_caption, ambient_category, location, timestamp }); // tool_1 compose
  const { moment_summary, question } = await summarizeMoment(moment_context, photoPath, st.question_style, st.moment_records); // model_6 generate
  // tool_1 expand: moment_records_1 -> moment_records_2
  const record = {
    id: photoId, photo: `/photos/${photoId}.jpg`, origin, timestamp,
    context: moment_context, photo_labels,
    summary: moment_summary, summaryHistory: [moment_summary],
    dialogue: [{ question, answer: null }],
  };
  st.moment_records.push(record);
  save();
  return { record, moment_summary, question };
}

/** Process 6: (moment_summary_1 + answer_1) -> [model_6 modify]~ -> (moment_summary_2 + question_2) -> [tool_1 modify] */
export async function enrichMoment(id, answer) {
  const st = getState();
  const rec = st.moment_records.find((m) => m.id === id);
  if (!rec) throw new Error('unknown moment');
  const open = rec.dialogue.find((d) => d.answer === null);
  if (open) open.answer = answer;
  const asked = rec.dialogue.length;
  const canAsk = asked < MAX_QUESTIONS;
  const r = await callModelValidated({
    actor: 'model_6',
    system: 'You are model_6, the writing companion inside a traveller\'s smart glasses. Output JSON only.',
    prompt: `Current moment summary:\n"""${rec.summary}"""\n\nThe traveller was asked: "${open?.question || ''}"\nThey answered aloud: "${answer}"\n\n` +
      'Update the summary (first person, 1–4 sentences) so it includes what the answer adds. Keep facts from the old summary. ' +
      (canAsk
        ? `Then decide whether one more short question (max 15 words) would add useful material for the blog; if so, give it in "question", otherwise return an empty string. Follow this question style: """${st.question_style || 'short and friendly'}"""`
        : 'Return an empty string for "question" — no more questions for this moment.'),
    schema: { type: 'object', properties: { moment_summary: { type: 'string' }, question: { type: 'string' } }, required: ['moment_summary', 'question'] },
  }, (r) => (r.moment_summary?.trim() ? null : 'summary required'));
  // tool_1 modify: write the new summary back into the record (keep earlier versions), enforce the question limit.
  rec.summary = r.moment_summary.trim();
  rec.summaryHistory.push(rec.summary);
  const question = canAsk && r.question?.trim() ? r.question.trim() : null;
  if (question) rec.dialogue.push({ question, answer: null });
  save();
  return { record: rec, moment_summary: rec.summary, question };
}
