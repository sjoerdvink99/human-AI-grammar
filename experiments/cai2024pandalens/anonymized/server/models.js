// One function per model operation in the design. Each prompt is built only from
// the representations in the state that precedes the step.
import { callModel } from './llm.js';

export const SIGNALS = ['visual', 'speech', 'sound', 'place'];
export const SPEECH_LABELS = ['none', 'conversation', 'laughter', 'exclamation', 'singing', 'reflection', 'important_statement'];
export const SOUND_LABELS = ['quiet', 'speech', 'music', 'crowd', 'nature', 'traffic', 'kitchen', 'water', 'wind', 'machinery', 'applause', 'other'];

const str = { type: 'string' };
const strArr = (min, max) => ({ type: 'array', items: str, minItems: min, maxItems: max });
const clean = (s) => String(s ?? '').trim();
function requireText(s, what) { const t = clean(s); if (!t) throw new Error(`Model returned empty ${what}`); return t; }

const fmtMemory = (m) => `- [${m.id}] ${new Date(m.moment.time).toLocaleString()} | ${m.moment.contextSummary} | caption: ${m.moment.photoCaption} | entry: ${m.entry.slice(0, 400)}`;

// ---------------- Process 1 (model_7) ----------------
// r1 -> r2*
export async function model7_generateQuestions(interviewPrompt) {
  const out = await callModel({
    role: 'model_7',
    system: 'You help a person set up an automatic life-logging journal. It watches the camera, microphone and location, and captures moments that match triggers the person cares about. Ask warm, concrete questions.',
    prompt: `Onboarding instruction:\n${interviewPrompt}\n\nWrite 4 to 6 short interview questions that reveal which everyday moments this person wants captured: people, activities, places, sounds and things they say.`,
    schema: { type: 'object', properties: { questions: strArr(4, 6) }, required: ['questions'] },
  });
  const questions = out.questions.map(clean).filter(Boolean);
  if (questions.length < 2) throw new Error('Too few questions generated');
  return questions;
}

// r3 -> r4*
export async function model7_generateTriggers(interviewAnswers) {
  const out = await callModel({
    role: 'model_7',
    system: 'You turn interview answers into capture triggers for a life-logging camera. Each trigger fires on one signal: "visual" (objects or scenes in the camera frame), "speech" (kind of speech heard), "sound" (ambient sound class), or "place" (being at a saved or new place).',
    prompt: `Interview answers:\n${interviewAnswers}\n\nPropose 6 to 10 candidate triggers. Each has a short label (2–4 words), one signal and 2–6 lowercase keywords.
For "speech" use keywords from: ${SPEECH_LABELS.join(', ')}.
For "sound" use keywords from: ${SOUND_LABELS.join(', ')}.
For "place" use keywords such as: new place, home, work, or a saved place name.
For "visual" use simple concrete nouns a vision model would output (e.g. dog, cake, sunset, bicycle).`,
    schema: {
      type: 'object', required: ['triggers'],
      properties: { triggers: { type: 'array', minItems: 3, maxItems: 10, items: {
        type: 'object', required: ['label', 'signal', 'keywords'],
        properties: { label: str, signal: { type: 'string', enum: SIGNALS }, keywords: strArr(1, 6) } } } },
    },
  });
  return validateTriggers(out.triggers);
}

export function validateTriggers(triggers) {
  return (triggers || [])
    .filter((t) => SIGNALS.includes(t.signal) && clean(t.label))
    .map((t, i) => ({
      id: `t${Date.now().toString(36)}${i}`,
      label: clean(t.label),
      signal: t.signal,
      keywords: (t.keywords || []).map((k) => clean(k).toLowerCase()).filter(Boolean),
    }))
    .filter((t) => t.keywords.length);
}

// ---------------- Process 2 (model_7) ----------------
// r6 -> r7*
export async function model7_generatePurposes(purposePrompt) {
  const out = await callModel({
    role: 'model_7',
    system: 'You help a person decide what their personal journal is for.',
    prompt: `Instruction:\n${purposePrompt}\n\nOffer 4 or 5 distinct purposes this journal could serve, each as one sentence written to the person (e.g. "Remember the small joys of raising your kids").`,
    schema: { type: 'object', properties: { purposes: strArr(4, 5) }, required: ['purposes'] },
  });
  return out.purposes.map(clean).filter(Boolean);
}

// r8 -> r9
export async function model7_translateGoal(purposeChoice) {
  const out = await callModel({
    role: 'model_7',
    system: 'You write the guiding goal of a personal journal. Other assistants will read this goal when writing entries and stories.',
    prompt: `Chosen purpose:\n${purposeChoice}\n\nRewrite it as a 2–4 sentence goal statement: what to pay attention to, what to remember, and what the person wants to get from it.`,
    schema: { type: 'object', properties: { goal: str }, required: ['goal'] },
  });
  return requireText(out.goal, 'goal');
}

// r9 -> r10*
export async function model7_generateStyleSamples(journalGoal) {
  const out = await callModel({
    role: 'model_7',
    system: 'You show writing-style options for a personal journal.',
    prompt: `Journal goal:\n${journalGoal}\n\nWrite 4 short sample entries (2–3 sentences each) about the same ordinary moment, each in a clearly different voice (e.g. poetic, matter-of-fact, humorous, letter-to-future-self). Give each a style name.`,
    schema: { type: 'object', required: ['samples'], properties: { samples: { type: 'array', minItems: 3, maxItems: 4,
      items: { type: 'object', required: ['style', 'text'], properties: { style: str, text: str } } } } },
  });
  return out.samples.filter((s) => clean(s.text)).map((s) => ({ style: clean(s.style), text: clean(s.text) }));
}

// (r9 + r11) -> r12
export async function model7_translateStyleGuide(journalGoal, styleChoice) {
  const out = await callModel({
    role: 'model_7',
    system: 'You write concise style guides for a journal-writing assistant.',
    prompt: `Journal goal:\n${journalGoal}\n\nChosen sample (${styleChoice.style}):\n${styleChoice.text}\n\nWrite a style guide of 4–6 bullet-like sentences: point of view, tense, tone, length, and what to include or avoid.`,
    schema: { type: 'object', properties: { styleGuide: str }, required: ['styleGuide'] },
  });
  return requireText(out.styleGuide, 'style guide');
}

// ---------------- Process 3 sensing models ----------------
// r13 -> r17*  (model_1 extract, vision)
export async function model1_extractVisualLabels(framePath, triggers) {
  const vocab = triggers.filter((t) => t.signal === 'visual').flatMap((t) => t.keywords);
  const out = await callModel({
    role: 'model_1',
    system: 'You are an object and scene tagger. Output only short lowercase nouns.',
    prompt: `List up to 10 objects, people, animals or scene types clearly visible in the camera frame, as single lowercase nouns.${vocab.length ? ` If any of these appear, use exactly these words: ${vocab.join(', ')}.` : ''}`,
    schema: { type: 'object', properties: { labels: strArr(0, 10) }, required: ['labels'] },
    images: [framePath],
  });
  return [...new Set(out.labels.map((l) => clean(l).toLowerCase()).filter(Boolean))].slice(0, 10);
}

// r16 -> r18  (model_2 assign). The CLI cannot hear audio, so the speech stream is given as
// its recognised text plus loudness features measured in the browser.
export async function model2_assignSpeechLabel(speech) {
  if (!clean(speech?.transcript) && !(speech?.features?.rms > 0.02)) return 'none';
  const out = await callModel({
    role: 'model_2',
    system: `You classify a few seconds of a person's speech into exactly one of: ${SPEECH_LABELS.join(', ')}.`,
    prompt: `Recognised speech: "${clean(speech?.transcript) || '(none recognised)'}"\nAcoustic features: ${JSON.stringify(speech?.features || {})}\nPick the single best label.`,
    schema: { type: 'object', properties: { label: { type: 'string', enum: SPEECH_LABELS } }, required: ['label'] },
  });
  return SPEECH_LABELS.includes(out.label) ? out.label : 'none';
}

// r15 -> r19* (process 3) and r15 -> r33 (process 5)  (model_3 assign)
export async function model3_assignSoundLabels(ambient) {
  const f = ambient?.features;
  if (!f) return ['quiet'];
  if (f.rms < 0.005) return ['quiet'];
  const out = await callModel({
    role: 'model_3',
    system: `You are an acoustic scene classifier. You receive features of a short ambient audio clip and pick 1–3 labels from: ${SOUND_LABELS.join(', ')}. rms is 0–1 loudness; centroidHz is spectral centroid; bands are relative energy in low(<300Hz)/mid(300–3000Hz)/high(>3000Hz); zcr is zero-crossing rate; variability is the std-dev of loudness over time.`,
    prompt: `Features: ${JSON.stringify(f)}\nMost likely labels, most likely first.`,
    schema: { type: 'object', properties: { labels: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: SOUND_LABELS } } }, required: ['labels'] },
  });
  const labels = out.labels.filter((l) => SOUND_LABELS.includes(l));
  return labels.length ? labels : ['other'];
}

// ---------------- model_4 translate: audio -> language ----------------
// Provider swap point for speech-to-text. The Claude CLI has no audio input, so by default
// this returns the transcript recognised in the browser (Web Speech API) or typed by the user.
export async function model4_translateSpeech({ audioPath, transcriptHint }) {
  void audioPath; // kept so an STT provider (e.g. Whisper) can use the stored audio file
  return clean(transcriptHint);
}

// ---------------- Process 5 ----------------
// r22 -> r32 (model_5 generate, vision)
export async function model5_generateCaption(photoPath, contextSummary) {
  const out = await callModel({
    role: 'model_5',
    system: 'You write vivid, factual one-sentence photo captions for a personal journal.',
    prompt: `Context: ${contextSummary}\nWrite one sentence (max 30 words) describing what is happening in the photo. Describe only what is visible.`,
    schema: { type: 'object', properties: { caption: str }, required: ['caption'] },
    images: [photoPath],
  });
  return requireText(out.caption, 'caption');
}

// (r34 + r22 + r12 + r28*) -> r35 + r36  (model_6 generate)
export async function model6_generateEntry({ moment, photoPath, styleGuide, memories }) {
  const out = await callModel({
    role: 'model_6',
    system: `You write first-draft personal journal entries from captured moments, then ask the person one follow-up question to deepen the entry.\nStyle guide:\n${styleGuide || 'Warm, first person, past tense, 80–150 words.'}`,
    prompt: `Captured moment:\n${JSON.stringify(moment, null, 2)}\n\nEarlier memories (for continuity; do not repeat them):\n${memories.slice(-8).map(fmtMemory).join('\n') || '(none yet)'}\n\nWrite the entry in the person's own voice, grounded only in the moment record, photo and voice note. Do not invent names or facts. Then write one specific follow-up question that would add what is missing (feelings, who, why it mattered).`,
    schema: { type: 'object', properties: { entry: str, followUp: str }, required: ['entry', 'followUp'] },
    images: photoPath ? [photoPath] : [],
  });
  return { entry: requireText(out.entry, 'entry'), followUp: requireText(out.followUp, 'follow-up') };
}

// ---------------- Process 6 ----------------
// (r35 + r38) -> r35_2 + r36_2  (model_6 modify)
export async function model6_modifyEntry({ entry, followUp, replyText, styleGuide }) {
  const out = await callModel({
    role: 'model_6',
    system: `You revise personal journal entries using the person's spoken answers.\nStyle guide:\n${styleGuide || 'Warm, first person, past tense.'}`,
    prompt: `Current entry:\n${entry}\n\nQuestion asked: ${followUp}\nPerson's answer: ${replyText}\n\nRevise the entry so it includes what the person said, in their voice. Keep everything still true. Then ask one new follow-up question, or return an empty string for followUp if the entry feels complete.`,
    schema: { type: 'object', properties: { entry: str, followUp: str }, required: ['entry', 'followUp'] },
  });
  return { entry: requireText(out.entry, 'entry'), followUp: clean(out.followUp) };
}

// ---------------- Process 7 ----------------
// (r28* + r9) -> r39*  (model_6 extract)
export async function model6_extractThemes({ memories, journalGoal }) {
  const ids = new Set(memories.map((m) => m.id));
  const out = await callModel({
    role: 'model_6',
    system: 'You find story threads that run through a person\'s journal memories.',
    prompt: `Journal goal:\n${journalGoal || '(not set)'}\n\nMemories:\n${memories.map(fmtMemory).join('\n')}\n\nExtract 3 to 6 themes that could each become a short story. For each, give a title, one-sentence description, and the ids of the memories that belong to it (only ids from the list).`,
    schema: { type: 'object', required: ['themes'], properties: { themes: { type: 'array', minItems: 1, maxItems: 6, items: {
      type: 'object', required: ['title', 'description', 'memoryIds'],
      properties: { title: str, description: str, memoryIds: strArr(1, 50) } } } } },
  });
  return out.themes
    .map((t, i) => ({ id: `th${i}`, title: clean(t.title), description: clean(t.description), memoryIds: t.memoryIds.filter((id) => ids.has(id)) }))
    .filter((t) => t.title && t.memoryIds.length);
}

// (r40* + r28*) -> r41  (model_6 generate)
export async function model6_generateStory({ themes, memories, styleGuide }) {
  const used = new Set(themes.flatMap((t) => t.memoryIds));
  const sel = memories.filter((m) => used.has(m.id));
  const out = await callModel({
    role: 'model_6',
    system: `You weave journal memories into a short personal story.\nStyle guide:\n${styleGuide || 'Warm, first person, past tense.'}`,
    prompt: `Selected themes:\n${themes.map((t) => `- ${t.title}: ${t.description}`).join('\n')}\n\nMemories:\n${sel.map(fmtMemory).join('\n')}\n\nWrite a story of 250–500 words with a title. Use only facts from these memories. Insert the marker [[photo:ID]] on its own line where a memory's photo should appear (ID = memory id).`,
    schema: { type: 'object', properties: { title: str, story: str }, required: ['title', 'story'] },
  });
  return { title: requireText(out.title, 'title'), story: requireText(out.story, 'story') };
}

// ---------------- Process 8 ----------------
// (r41 + r43) -> r41  (model_6 modify)
export async function model6_modifyStory({ title, story, editText }) {
  const out = await callModel({
    role: 'model_6',
    system: 'You edit a personal story exactly as the author asks, keeping [[photo:ID]] markers unless asked to move or remove them.',
    prompt: `Title: ${title}\n\nStory:\n${story}\n\nAuthor's edit request: ${editText}\n\nReturn the full revised title and story.`,
    schema: { type: 'object', properties: { title: str, story: str }, required: ['title', 'story'] },
  });
  return { title: requireText(out.title, 'title'), story: requireText(out.story, 'story') };
}
