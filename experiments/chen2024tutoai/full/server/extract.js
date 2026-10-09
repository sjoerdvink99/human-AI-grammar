// model_1 (language model): two operations, one prompt each.
//   P1.1 [model_1 extract]~  video_1 + transcript_1 -> steps_1
//   P2.1 [model_1 extract]~  video_1 + transcript_1 -> objects_1
import { callModel } from './model.js';

const fmt = (s) => {
  const m = Math.floor(s / 60);
  const sec = (s - m * 60).toFixed(1).padStart(4, '0');
  return `${m}:${sec}`;
};

export function transcriptToText(transcript) {
  return transcript.map((seg) => `[${seg.start.toFixed(1)}s-${seg.end.toFixed(1)}s | ${fmt(seg.start)}] ${seg.text}`).join('\n');
}

const STEPS_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          start: { type: 'number' },
          end: { type: 'number' },
        },
        required: ['description', 'start', 'end'],
      },
    },
  },
  required: ['steps'],
};

const OBJECTS_SCHEMA = {
  type: 'object',
  properties: { objects: { type: 'array', items: { type: 'string' } } },
  required: ['objects'],
};

const SYSTEM =
  'You analyse instructional videos of physical tasks (cooking, crafts, repairs, etc.) from their timestamped transcripts. Respond only with the requested structured output.';

/** Validate & normalise steps against the representation "step descriptions with start and end times". */
export function validateSteps(raw, duration) {
  const dur = duration && duration > 0 ? duration : Infinity;
  let steps = (raw || [])
    .filter((s) => s && typeof s.description === 'string' && s.description.trim())
    .map((s) => {
      let start = Math.max(0, Number(s.start) || 0);
      let end = Number(s.end);
      if (!Number.isFinite(end)) end = start + 5;
      start = Math.min(start, dur);
      end = Math.min(Math.max(end, start + 0.5), dur);
      return { description: s.description.trim(), start, end };
    })
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  return steps.map((s, i) => ({ id: `s${i + 1}`, ...s }));
}

export function validateObjects(raw) {
  const seen = new Set();
  const out = [];
  for (const o of raw || []) {
    if (typeof o !== 'string') continue;
    const name = o.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!name || name.length > 60 || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export async function extractSteps({ transcript, duration, title }) {
  const prompt = `Instructional video${title ? ` "${title}"` : ''}, duration ${duration ? duration.toFixed(1) + ' s' : 'unknown'}.

Timestamped transcript:
${transcriptToText(transcript)}

Segment this tutorial into its sequence of procedural steps (actions the viewer must perform). For each step give:
- "description": one short imperative sentence (e.g. "Whisk the eggs with the sugar"), naming the objects/ingredients/tools used;
- "start" and "end": times in seconds within the video, based on when the step is described/performed in the transcript.
Skip greetings, sponsor messages and outros. Steps must be in chronological order and must not overlap. Typically 4-15 steps.`;
  const out = await callModel({ prompt, system: SYSTEM, schema: STEPS_SCHEMA });
  return validateSteps(out.steps, duration);
}

export async function extractObjects({ transcript, title }) {
  const prompt = `Instructional video${title ? ` "${title}"` : ''}.

Timestamped transcript:
${transcriptToText(transcript)}

List the physical objects required to complete this tutorial: ingredients, materials, tools and equipment. Use short, concrete, lowercase noun phrases as they are called in the transcript (e.g. "eggs", "mixing bowl", "whisk"). Only include things that are physically used and would be visible in the video; no abstract concepts, no body parts. Do not list the same object twice.`;
  const out = await callModel({ prompt, system: SYSTEM, schema: OBJECTS_SCHEMA });
  return validateObjects(out.objects);
}
