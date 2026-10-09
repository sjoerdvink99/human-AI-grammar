// Process 1, [model translate]~ : r1+r2+r3+r4 -> r5 (audio).
// The model writes a symbolic score (validated JSON); the score is rendered to raw audio here.
import type { Features, Item, Score, ScoreNote, Waveform } from '../../shared/types.ts';
import { callModel, extractJson } from '../model.ts';
import { renderScore } from '../audio/synth.ts';

const WAVES: Waveform[] = ['sine', 'triangle', 'square', 'saw', 'pluck', 'pad'];
const SYSTEM =
  'You are a composer who sonifies artworks. You answer with one JSON object only, no prose, no code fences.';

export function buildPrompt(item: Item, f: Features): string {
  return `Translate this artwork into a short piece of music.

Caption (r2): ${item.caption}
Record (r3): ${JSON.stringify(item.record)}
Image measurements (r4, each 0..1): ${JSON.stringify({
    brightness: f.brightness,
    saturation: f.saturation,
    warmth: f.warmth,
    contrast: f.contrast,
    complexity: f.complexity,
    hue: f.hue,
  })}

Guidance: brightness -> register and major/minor; warmth -> timbre (warm: pad/triangle/sine, cold: square/pluck); saturation and contrast -> dynamics and density; complexity -> number of notes and rhythmic activity. Let the caption's mood shape the melody.

Return JSON with exactly these fields:
{
  "title": string,
  "tempo": number (40-180 bpm),
  "key": string (e.g. "D"),
  "scale": string (e.g. "minor pentatonic"),
  "lead": one of ${WAVES.join('|')},
  "bass": one of ${WAVES.join('|')},
  "chord": one of ${WAVES.join('|')},
  "durationSec": number (6-16),
  "notes": array of 12-80 notes {"pitch": MIDI int 28-100, "start": beat number >= 0, "dur": beats > 0, "vel": 0-1, "voice": "lead"|"bass"|"chord"},
  "rationale": one or two sentences explaining how the image shaped the music
}
All notes must end before durationSec.`;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const wave = (x: unknown, d: Waveform): Waveform => (WAVES.includes(x as Waveform) ? (x as Waveform) : d);

/** Validate and clamp a model-produced score. Throws if unusable. */
export function validateScore(raw: unknown): Score {
  if (!raw || typeof raw !== 'object') throw new Error('score is not an object');
  const o = raw as Record<string, unknown>;
  const tempo = clamp(num(o.tempo, 90), 40, 180);
  const durationSec = clamp(num(o.durationSec, 10), 4, 20);
  const maxBeat = (durationSec * tempo) / 60;
  if (!Array.isArray(o.notes)) throw new Error('score has no notes array');
  const notes: ScoreNote[] = [];
  for (const n of o.notes.slice(0, 200)) {
    if (!n || typeof n !== 'object') continue;
    const r = n as Record<string, unknown>;
    const start = num(r.start, -1);
    if (start < 0 || start >= maxBeat) continue;
    const voice = r.voice === 'bass' || r.voice === 'chord' ? r.voice : 'lead';
    notes.push({
      pitch: Math.round(clamp(num(r.pitch, 60), 24, 108)),
      start,
      dur: clamp(num(r.dur, 1), 0.05, maxBeat - start),
      vel: clamp(num(r.vel, 0.7), 0, 1),
      voice,
    });
  }
  if (notes.length < 4) throw new Error('score has fewer than 4 usable notes');
  return {
    title: String(o.title ?? 'Untitled').slice(0, 120),
    tempo,
    key: String(o.key ?? 'C').slice(0, 8),
    scale: String(o.scale ?? 'major').slice(0, 40),
    lead: wave(o.lead, 'triangle'),
    bass: wave(o.bass, 'sine'),
    chord: wave(o.chord, 'pad'),
    durationSec,
    notes,
    rationale: String(o.rationale ?? '').slice(0, 600),
  };
}

/** One model call per item; retries once on invalid output. */
export async function translateToMusic(item: Item, f: Features): Promise<{ score: Score; samples: Float32Array }> {
  const prompt = buildPrompt(item, f);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel(
        attempt === 0 ? prompt : prompt + '\n\nYour previous answer was invalid. Reply with the JSON object only.',
        { system: SYSTEM },
      );
      const score = validateScore(extractJson(text));
      return { score, samples: renderScore(score) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
