// Process 5 (moment processing) and process 6 (question–answer loop on a moment).
import { randomUUID } from 'node:crypto';
import { callModel } from '../llm.ts';
import { AUDIO_DIR, PHOTO_DIR, dataPath, saveBase64, store } from '../store.ts';
import { describeAudio } from './sensing.ts';
import { tool1ComposeMomentContext } from '../../shared/compose.ts';
import {
  AUDIO_TYPES,
  type AudioFeatures, type AudioType, type MomentContext, type MomentRecord, type NewMomentRequest, type PendingMoment, type PhotoLabel, type QA,
} from '../../shared/types.ts';

export const DEFAULT_QUESTION_STYLE =
  '- one short, friendly question\n- ask about what the traveller felt or noticed\n- never ask about something already answered';

const SYSTEM_6 =
  'You are a travel-journal companion. You keep a short summary of each captured moment of a trip and ask the traveller one spoken question at a time ' +
  'to collect material for a blog. Write the summary in first person from the traveller\'s perspective, only with facts present in the inputs.';

const extOf = (mime: string | null) => (mime?.includes('mp4') ? 'm4a' : mime?.includes('ogg') ? 'ogg' : 'webm');

/** Process 5 state of moments not yet expanded into moment_records. */
export const pending = new Map<string, PendingMoment>();

// (photo_1) -> [tool_2 extract] -> (photo_labels_1: label record)* + (ocr_text_1)
// tool_2 stands for a label-detection + OCR service; none is installed, so a strictly-schemed vision call implements it.
export async function tool2ExtractPhotoLabels(photoFile: string): Promise<{ photoLabels: PhotoLabel[]; ocrText: string }> {
  const out = await callModel<{ labels: PhotoLabel[]; ocrText: string }>({
    role: 'tool_2',
    system: 'You act as an image label-detection and OCR service. You are literal: no interpretation, no story.',
    prompt:
      'Return up to 10 labels for what the image contains (1–3 words each) with a confidence score 0–1, ' +
      'and ocrText: all legible text in the image verbatim, lines separated by newlines, or "" when there is none.',
    schema: {
      type: 'object',
      properties: {
        labels: {
          type: 'array', maxItems: 10,
          items: { type: 'object', properties: { description: { type: 'string' }, score: { type: 'number', minimum: 0, maximum: 1 } }, required: ['description', 'score'] },
        },
        ocrText: { type: 'string' },
      },
      required: ['labels', 'ocrText'],
    },
    images: [photoFile],
  });
  return {
    photoLabels: (out.labels ?? [])
      .filter((l) => l.description?.trim())
      .map((l) => ({ description: l.description.trim().toLowerCase(), score: Math.max(0, Math.min(1, Number(l.score) || 0)) })),
    ocrText: (out.ocrText ?? '').trim(),
  };
}

// (photo_1) + (location_1) + (timestamp_1) + (voice_transcript_1) + (photo_labels_1)* + (ocr_text_1) -> [model_5 generate]~ -> (photo_caption_1)
export async function model5GenerateCaption(
  photoFile: string, labels: PhotoLabel[], ocrText: string, voiceTranscript: string,
): Promise<string> {
  const out = await callModel<{ caption: string }>({
    role: 'model_5',
    system: 'You write factual one-sentence captions for travel photos.',
    prompt:
      `Detected labels: ${labels.map((l) => l.description).join(', ') || 'none'}\n` +
      `Text visible in the photo: ${ocrText ? JSON.stringify(ocrText) : 'none'}\n` +
      `What the traveller said when taking it: ${voiceTranscript ? JSON.stringify(voiceTranscript) : 'nothing'}\n\n` +
      'Write one descriptive caption (max 25 words) of what the photo shows. Use visible text (e.g. a sign) to name the place if it helps.',
    schema: { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] },
    images: [photoFile],
  });
  const c = (out.caption ?? '').trim();
  if (!c) throw new Error('model_5 returned an empty caption');
  return c;
}

// (ambient_audio_1) -> [model_3 assign] -> (ambient_category_1: label categorical)
export async function model3AssignAmbientCategory(ambient: AudioFeatures | null): Promise<AudioType | null> {
  if (!ambient) return null;
  const out = await callModel<{ category: AudioType }>({
    role: 'model_3',
    system: 'You are an acoustic-scene classifier. You receive numeric features of an audio window (no raw audio) and infer what kinds of sound are present.',
    prompt: `Features of the ambient sound when the photo was taken: ${describeAudio(ambient)}\n\nAssign the single best ambient category from: ${AUDIO_TYPES.join(', ')}.`,
    schema: { type: 'object', properties: { category: { type: 'string', enum: [...AUDIO_TYPES] } }, required: ['category'] },
  });
  return AUDIO_TYPES.includes(out.category) ? out.category : 'other';
}

const contextText = (c: MomentContext) =>
  [
    `Time: ${c.timeText}`,
    `Location: ${c.location ? `${c.location.lat.toFixed(5)}, ${c.location.lon.toFixed(5)}` : 'unknown'}`,
    `Photo caption: ${c.photoCaption}`,
    `Photo labels: ${c.photoLabels.map((l) => l.description).join(', ') || 'none'}`,
    `Text visible in photo: ${c.ocrText || 'none'}`,
    `Ambient sound: ${c.ambientCategory ?? 'unknown'}`,
    `Traveller's spoken comment: ${c.voiceTranscript || '(none)'}`,
  ].join('\n');

const recordsDigest = (records: MomentRecord[]) =>
  records.slice(-6).map((r) => `- ${r.context.timeText}: ${r.summary}`).join('\n') || '(none yet)';

const SUMMARY_QUESTION_SCHEMA = {
  type: 'object',
  properties: { summary: { type: 'string' }, question: { type: 'string' } },
  required: ['summary', 'question'],
};

// (moment_context_1) + (photo_1) + (question_style_1) + (moment_records_1)* -> [model_6 generate]~ -> (moment_summary_1) + (question_1)
export async function model6GenerateSummaryQuestion(
  context: MomentContext, photoFile: string, questionStyle: string, records: MomentRecord[],
): Promise<{ summary: string; question: string }> {
  const out = await callModel<{ summary: string; question: string }>({
    role: 'model_6',
    system: SYSTEM_6,
    prompt:
      `New moment:\n${contextText(context)}\n\nEarlier moments of this trip:\n${recordsDigest(records)}\n\n` +
      `Question style to follow:\n${questionStyle || DEFAULT_QUESTION_STYLE}\n\n` +
      'Write a 2–3 sentence summary of this moment, and one question (max 25 words) to ask the traveller about it by voice. ' +
      'The question should gather what the photo and comment cannot tell: feelings, story, people, sensory detail, or links to earlier moments.',
    schema: SUMMARY_QUESTION_SCHEMA,
    images: [photoFile],
  });
  const summary = (out.summary ?? '').trim();
  if (!summary) throw new Error('model_6 returned an empty summary');
  return { summary, question: (out.question ?? '').trim() };
}

// (moment_records_1)* + (moment_summary_1) + (question_1) + ... -> [tool_1 expand] -> (moment_records_2)*
export function tool1ExpandRecords(record: MomentRecord): MomentRecord[] {
  const records = store.getMoments();
  records.push(record);
  store.saveMoments(records);
  return records;
}

/** Starts process 5 for a captured moment; returns immediately with the pending entry. */
export function startMoment(req: NewMomentRequest): PendingMoment {
  const id = `m-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const photoUrl = saveBase64(PHOTO_DIR, `${id}.jpg`, req.photo);
  const voiceCommentUrl = req.voiceComment ? saveBase64(AUDIO_DIR, `${id}-comment.${extOf(req.voiceCommentMime)}`, req.voiceComment) : null;
  const p: PendingMoment = { id, photoUrl, step: 'model_4 translate: transcript received', createdAt: Date.now() };
  pending.set(id, p);
  void runMomentPipeline(id, req, photoUrl, voiceCommentUrl).catch((e) => {
    p.step = 'failed';
    p.error = e instanceof Error ? e.message : String(e);
  });
  return p;
}

async function runMomentPipeline(id: string, req: NewMomentRequest, photoUrl: string, voiceCommentUrl: string | null) {
  const p = pending.get(id)!;
  const photoFile = dataPath(photoUrl);
  const profile = store.getProfile();
  const voiceTranscript = req.voiceTranscript ?? ''; // model_4 translate ran in the browser while recording

  p.step = 'tool_2 extract: photo labels and text';
  const { photoLabels, ocrText } = await tool2ExtractPhotoLabels(photoFile);

  p.step = 'model_5 generate: caption · model_3 assign: ambient sound';
  // model_3 does not depend on model_5's output, so both run concurrently.
  const [photoCaption, ambientCategory] = await Promise.all([
    model5GenerateCaption(photoFile, photoLabels, ocrText, voiceTranscript),
    model3AssignAmbientCategory(req.ambientAudio),
  ]);

  p.step = 'tool_1 compose: moment context';
  const context = tool1ComposeMomentContext({
    timestamp: req.timestamp, location: req.location, voiceTranscript, photoLabels, ocrText, photoCaption, ambientCategory,
  });

  p.step = 'model_6 generate: summary and question';
  const { summary, question } = await model6GenerateSummaryQuestion(context, photoFile, profile.questionStyle, store.getMoments());

  p.step = 'tool_1 expand: saving to journal';
  tool1ExpandRecords({
    id, trigger: req.trigger, photoUrl, voiceCommentUrl, ambientAudio: req.ambientAudio, context,
    summary, question, summaryHistory: [], qa: [], createdAt: Date.now(),
  });
  pending.delete(id);
}

// P6 — (moment_summary_1) + (answer_1) -> [model_6 modify]~ -> (moment_summary_2) + (question_2)
export async function model6ModifySummary(
  record: MomentRecord, answer: string, questionStyle: string,
): Promise<{ summary: string; question: string }> {
  const history = record.qa.map((q) => `Q: ${q.question}\nA: ${q.answer}`).join('\n') || '(none)';
  const out = await callModel<{ summary: string; question: string }>({
    role: 'model_6',
    system: SYSTEM_6,
    prompt:
      `Moment:\n${contextText(record.context)}\n\nCurrent summary:\n${record.summary}\n\nEarlier questions and answers:\n${history}\n\n` +
      `Latest question: ${record.question}\nTraveller's answer: ${answer}\n\n` +
      `Question style to follow:\n${questionStyle || DEFAULT_QUESTION_STYLE}\n\n` +
      'Rewrite the summary (max 5 sentences) so it includes what the answer adds. Then write the next question (max 25 words) that would add something new; ' +
      'return an empty question if the moment is already well covered.',
    schema: SUMMARY_QUESTION_SCHEMA,
  });
  const summary = (out.summary ?? '').trim();
  if (!summary) throw new Error('model_6 returned an empty summary');
  return { summary, question: (out.question ?? '').trim() };
}

// P6 — [tool_1 modify]: write summary_2/question_2 back into the record; they become the current summary/question (loop).
export function tool1ModifyRecord(id: string, update: { summary: string; question: string; qa: QA }): MomentRecord {
  const records = store.getMoments();
  const r = records.find((m) => m.id === id);
  if (!r) throw new Error('moment not found');
  r.summaryHistory.push(r.summary);
  r.qa.push(update.qa);
  r.summary = update.summary;
  r.question = update.question;
  store.saveMoments(records);
  return r;
}

export async function answerQuestion(id: string, answer: string, audio: string | null, mime: string | null): Promise<MomentRecord> {
  const record = store.getMoments().find((m) => m.id === id);
  if (!record) throw new Error('moment not found');
  if (!answer.trim()) throw new Error('The answer is empty.');
  const answerAudioUrl = audio ? saveBase64(AUDIO_DIR, `${id}-answer-${record.qa.length + 1}.${extOf(mime)}`, audio) : undefined;
  const next = await model6ModifySummary(record, answer.trim(), store.getProfile().questionStyle);
  return tool1ModifyRecord(id, {
    ...next,
    qa: { question: record.question, answer: answer.trim(), answerAudioUrl, at: Date.now() },
  });
}
