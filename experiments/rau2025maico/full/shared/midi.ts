import * as ToneMidi from '@tonejs/midi';
import type { Melody, Note } from './types.ts';

// @tonejs/midi ships CommonJS for Node and ESM for bundlers; support both interop shapes.
type MidiModule = typeof import('@tonejs/midi');
const mod = ToneMidi as unknown as MidiModule & { default?: MidiModule };
const Midi = mod.Midi ?? mod.default!.Midi;

export const DEFAULT_BPM = 120;

/**
 * Parses a MIDI file into a monophonic primer: notes are quantised to 16th steps, the track with
 * the most notes is used, and simultaneous notes are reduced to the highest one (skyline).
 */
export function melodyFromMidi(data: ArrayBuffer | Uint8Array, name: string): Melody {
  const midi = new Midi(data instanceof Uint8Array ? data : new Uint8Array(data));
  const track = [...midi.tracks].sort((a, b) => b.notes.length - a.notes.length)[0];
  if (!track || track.notes.length === 0) throw new Error('The MIDI file contains no notes.');
  const ppq = midi.header.ppq || 480;
  const step = ppq / 4;
  const raw: Note[] = track.notes.map((n) => ({
    pitch: n.midi,
    start: Math.round(n.ticks / step),
    duration: Math.max(1, Math.round(n.durationTicks / step)),
  }));
  const first = Math.min(...raw.map((n) => n.start));
  raw.forEach((n) => (n.start -= first));
  const notes = monophonize(raw);
  const end = Math.max(...notes.map((n) => n.start + n.duration));
  return { name, notes, length: Math.ceil(end / 16) * 16 };
}

/** Keeps a single voice: highest pitch wins at equal onsets, earlier notes are cut at the next onset. */
export function monophonize(notes: Note[]): Note[] {
  const byStart = new Map<number, Note>();
  for (const n of notes) {
    const cur = byStart.get(n.start);
    if (!cur || n.pitch > cur.pitch) byStart.set(n.start, { ...n });
  }
  const sorted = [...byStart.values()].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length - 1; i++) {
    const maxDur = sorted[i + 1].start - sorted[i].start;
    if (sorted[i].duration > maxDur) sorted[i].duration = maxDur;
  }
  return sorted.filter((n) => n.duration > 0);
}

/** Writes one or more voices as a multi-track Standard MIDI File. */
export function midiFromVoices(voices: Note[][], name: string, bpm = DEFAULT_BPM): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(bpm);
  midi.header.name = name;
  const secPerStep = 60 / bpm / 4;
  voices.forEach((voice, i) => {
    const track = midi.addTrack();
    track.name = voices.length > 1 ? `Voice ${i + 1}` : name;
    track.channel = i;
    for (const n of voice) {
      track.addNote({ midi: n.pitch, time: n.start * secPerStep, duration: n.duration * secPerStep, velocity: 0.8 });
    }
  });
  return midi.toArray();
}
