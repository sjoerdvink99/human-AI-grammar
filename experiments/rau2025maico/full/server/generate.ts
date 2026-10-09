import type { GenerateEvent, Melody, ModelId, MonoSample, Note, SamplingSettings } from '../shared/types.ts';
import { applyConstraints } from '../shared/constraints.ts';
import { monophonize } from '../shared/midi.ts';
import { callModel, extractJson } from './llm.ts';

/**
 * The "pretrained symbolic music generation models" of the design. Each is a distinct model role
 * with its own system prompt; all share the same output schema.
 */
export const MODEL_CONFIGS: Record<ModelId, { describe: string }> = {
  variation: {
    describe:
      'You are VARIATION, a melodic variation model. Produce variations that clearly keep the identity of the primer: keep its overall contour and motivic cells, and vary details such as ornaments, passing tones, neighbour notes, octave displacements and small rhythmic changes.',
  },
  continuation: {
    describe:
      'You are CONTINUATION, a melody continuation model. Each output is a phrase that could directly FOLLOW the primer: start where the primer ends (musically), develop its motifs by sequence, inversion, augmentation or fragmentation, and move towards a cadence.',
  },
  improvisation: {
    describe:
      'You are IMPROVISATION, a free melodic improvisation model. Use the primer only as inspiration for mood, register and key; invent new motifs, contours and rhythms.',
  },
  rhythmic: {
    describe:
      'You are RHYTHMIC, a rhythm transformation model. Keep the primer\'s pitch material and pitch order as much as possible but substantially re-shape its rhythm: syncopation, dotted rhythms, repeated notes, rests, augmentation/diminution.',
  },
};

function temperatureText(t: number): string {
  if (t <= 0.5) return 'very conservative: predictable, close to typical choices, minimal surprises';
  if (t <= 0.9) return 'moderately conservative';
  if (t <= 1.2) return 'balanced: musical with some surprise';
  if (t <= 1.6) return 'adventurous: unusual intervals, rhythms and chromaticism are welcome';
  return 'very wild: highly surprising and diverse, even at the cost of conventional coherence';
}

/** One prompt per (model, temperature) run, built only from primer + sampling_settings. */
export function buildPrompt(model: ModelId, primer: Melody, temperature: number, count: number): string {
  const notes = primer.notes.map((n) => [n.pitch, n.start, n.duration]);
  return [
    MODEL_CONFIGS[model].describe,
    '',
    'Melodies are monophonic (one note at a time) and encoded as a JSON list of notes [pitch, start, duration]:',
    '- pitch: MIDI note number (60 = middle C)',
    '- start: onset in sixteenth-note steps from the beginning (0-based)',
    '- duration: length in sixteenth-note steps (>= 1)',
    `Time signature 4/4; 16 steps = one bar. Every output melody must fit within ${primer.length} steps (${primer.length / 16} bars): start + duration <= ${primer.length}. Notes must not overlap in time.`,
    '',
    `PRIMER (${primer.length} steps): ${JSON.stringify(notes)}`,
    '',
    `Sampling temperature: ${temperature.toFixed(2)} — ${temperatureText(temperature)}.`,
    `Generate ${count} different melodies. Make them distinct from each other.`,
    '',
    'Answer with JSON only, no prose, exactly in this shape:',
    '{"samples": [[[pitch, start, duration], ...], ...]}',
  ].join('\n');
}

/**
 * Validates model output against the monophonic_samples description: integer MIDI pitches,
 * notes inside the primer's time span, no overlapping notes, at least 3 notes, no duplicates.
 */
export function validateSamples(raw: unknown, length: number): { melodies: Note[][]; dropped: number } {
  const list = (raw as { samples?: unknown })?.samples;
  if (!Array.isArray(list)) throw new Error('Model output has no "samples" array');
  const melodies: Note[][] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const m of list) {
    if (!Array.isArray(m)) {
      dropped++;
      continue;
    }
    const notes: Note[] = [];
    for (const n of m) {
      if (!Array.isArray(n) || n.length < 3) continue;
      const [p, s, d] = n.map(Number);
      if (![p, s, d].every(Number.isFinite)) continue;
      const pitch = Math.round(p);
      const start = Math.round(s);
      let duration = Math.round(d);
      if (pitch < 0 || pitch > 127 || start < 0 || start >= length || duration < 1) continue;
      duration = Math.min(duration, length - start);
      notes.push({ pitch, start, duration });
    }
    const mono = monophonize(notes);
    const key = JSON.stringify(mono);
    if (mono.length < 3 || seen.has(key)) {
      dropped++;
      continue;
    }
    seen.add(key);
    melodies.push(mono);
  }
  return { melodies, dropped };
}

async function pool<T>(tasks: (() => Promise<T>)[], concurrency: number): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next++;
      await tasks[i]();
    }
  });
  await Promise.all(workers);
}

/**
 * Process 1: [model generate]~ followed by [tool modify].
 * Runs one model call per (model, temperature), streaming results through `emit`.
 */
export async function generateSamples(
  primer: Melody,
  settings: SamplingSettings,
  session: number,
  emit: (e: GenerateEvent) => void,
): Promise<void> {
  const runs = settings.models.flatMap((model) => settings.temperatures.map((temperature) => ({ model, temperature })));
  emit({ type: 'start', runs: runs.length });
  let counter = 0;
  await pool(
    runs.map(({ model, temperature }) => async () => {
      try {
        const text = await callModel(buildPrompt(model, primer, temperature, settings.samplesPerRun));
        const { melodies, dropped } = validateSamples(extractJson(text), primer.length);
        const samples: MonoSample[] = melodies.slice(0, settings.samplesPerRun).map((notes) => {
          // [tool modify] — enforce pitch-range / pitch-class constraints
          const fixed = settings.constraintsEnabled ? applyConstraints(notes, settings.constraints) : { notes, moved: 0 };
          return {
            id: `S${session}-${++counter}`,
            session,
            model,
            temperature,
            notes: fixed.notes,
            length: primer.length,
            version: 2,
            movedNotes: fixed.moved,
          };
        });
        emit({ type: 'run', model, temperature, samples, dropped });
      } catch (e) {
        emit({ type: 'error', model, temperature, message: (e as Error).message });
      }
    }),
    Number(process.env.MUSIC_LLM_CONCURRENCY ?? 4),
  );
  emit({ type: 'done' });
}
