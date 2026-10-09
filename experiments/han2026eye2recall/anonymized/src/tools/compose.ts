// tool_2 compose — builds instruction records (r9, r12, r18, r21) and the transcript (r17).
import type { CollectionImage, Overlay, PromptRecord, Turn } from "../types.ts";

export const TUTOR_SYSTEM =
  "You are a patient spoken tutor helping a learner study an image. An automatic detector, trained on " +
  "example images annotated by people, has highlighted numbered regions of interest in the image. You do not " +
  "see the pixels: you only know the image metadata and the detected regions (number, position, size, detector " +
  "confidence). Never invent visual details beyond that; instead, ask the learner to look and describe. " +
  "Everything you write is read aloud by a speech synthesizer: write plain conversational sentences, no " +
  "markdown, no bullet points, no emojis, and refer to regions as 'region one', 'region two', and so on.";

/** what the model may know about r5 + r8 */
export function imageContext(image: CollectionImage, overlay: Overlay, collectionName: string) {
  return {
    collection: collectionName,
    image: { name: image.name, width: image.width, height: image.height },
    detectedRegions: overlay.regions.map((r) => ({
      region: r.index,
      position: r.position,
      percentOfImage: Math.round(r.areaFraction * 1000) / 10,
      detectorConfidence: Math.round(r.meanScore * 100) / 100,
    })),
  };
}

/** r5 + r8 -> r9 */
export function composeIntroPrompt(image: CollectionImage, overlay: Overlay, collectionName: string): PromptRecord {
  return {
    step: "r9",
    system: TUTOR_SYSTEM,
    task:
      "Introduce this image to the learner in three or four short sentences: say which collection it comes " +
      "from, how many regions the detector highlighted and roughly where they are, and what the learner will " +
      "do next (look closely and answer questions). If no regions were found, say so. Do not ask a question yet.",
    context: imageContext(image, overlay, collectionName),
  };
}

/** r5 + r8 -> r12 */
export function composeQuestionPrompt(image: CollectionImage, overlay: Overlay, collectionName: string): PromptRecord {
  return {
    step: "r12",
    system: TUTOR_SYSTEM,
    task:
      "Ask the learner exactly one open question about the highlighted regions that they can answer by " +
      "looking at the image, for example about the appearance, boundary, colour, or whether the detector is " +
      "right. One or two sentences. Output only the question.",
    context: imageContext(image, overlay, collectionName),
  };
}

/** r17 + r5 + r8 -> r18 */
export function composeFollowUpPrompt(
  transcript: Turn[],
  image: CollectionImage,
  overlay: Overlay,
  collectionName: string,
): PromptRecord {
  return {
    step: "r18",
    system: TUTOR_SYSTEM,
    task:
      "Respond to the learner's latest answer in the transcript. First give brief, specific feedback on " +
      "what they said (acknowledge good observations, gently correct or probe vague ones). Then ask exactly " +
      "one new question that goes a step deeper or moves to another region. At most four sentences in total.",
    context: {
      ...imageContext(image, overlay, collectionName),
      transcript: transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
    },
  };
}

/** r17 + r5 + r1* -> r21 */
export function composeSummaryPrompt(
  transcript: Turn[],
  image: CollectionImage,
  collection: CollectionImage[],
  collectionName: string,
  studied: string[],
  annotatedIds: string[],
): PromptRecord {
  return {
    step: "r21",
    system: TUTOR_SYSTEM,
    json: true,
    task:
      "The learner has finished this image. Return a JSON object with keys: " +
      '"summary" (three or four spoken sentences summarising what the learner observed, what they did well, ' +
      'and one thing to pay attention to next time), "nextImageId" (the id of the image from the collection ' +
      'the learner should study next; prefer images not yet studied and not annotated, and never the current ' +
      'image), and "reason" (one spoken sentence explaining the choice).',
    context: {
      collection: collectionName,
      currentImage: { id: image.id, name: image.name },
      transcript: transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
      images: collection.map((i) => ({
        id: i.id,
        name: i.name,
        studied: studied.includes(i.id),
        annotated: annotatedIds.includes(i.id),
      })),
    },
  };
}

export function promptText(rec: PromptRecord): string {
  return `TASK:\n${rec.task}\n\nCONTEXT (JSON):\n${JSON.stringify(rec.context, null, 2)}`;
}

/** r16 (+ the tutor utterance it answers) -> r17: append to the dialogue transcript */
export function appendTurns(transcript: Turn[], ...turns: Turn[]): Turn[] {
  return [...transcript, ...turns.filter((t) => t.text.trim())];
}
