// SynthPatch DSL — the formal medium of r2*, r5 and r7.
//
//   # Warm Pad — slow, soft saw pad with gentle filter movement
//   patch "Warm Pad"
//   osc1 wave=saw octave=0 detune=-7 level=0.5
//   filter type=lowpass cutoff=1200 resonance=0.2 envamount=0.3
//   ...
//
// Lines starting with "#" are comments; the first comment is the preset description.
// Every section has a fixed set of parameters with ranges (PATCH_SCHEMA).

import type { PatchEdit } from "./types.ts";

type NumParam = { kind: "num"; min: number; max: number; def: number; doc: string };
type EnumParam = { kind: "enum"; values: string[]; def: string; doc: string };
type Param = NumParam | EnumParam;

const num = (min: number, max: number, def: number, doc: string): NumParam => ({ kind: "num", min, max, def, doc });
const en = (values: string[], def: string, doc: string): EnumParam => ({ kind: "enum", values, def, doc });

const WAVES = ["sine", "saw", "square", "triangle"];

export const PATCH_SCHEMA: Record<string, Record<string, Param>> = {
  osc1: {
    wave: en(WAVES, "saw", "waveform"),
    octave: num(-3, 2, 0, "octave offset"),
    detune: num(-50, 50, 0, "detune in cents"),
    level: num(0, 1, 0.8, "mix level"),
  },
  osc2: {
    wave: en(WAVES, "square", "waveform"),
    octave: num(-3, 2, 0, "octave offset"),
    detune: num(-50, 50, 0, "detune in cents"),
    level: num(0, 1, 0, "mix level"),
  },
  noise: { level: num(0, 1, 0, "white noise mix level") },
  filter: {
    type: en(["lowpass", "highpass", "bandpass"], "lowpass", "filter type"),
    cutoff: num(30, 18000, 4000, "cutoff frequency in Hz"),
    resonance: num(0, 0.95, 0.1, "resonance"),
    envamount: num(-1, 1, 0, "filter envelope amount (±1 = ±6 octaves)"),
    keytrack: num(0, 1, 0.5, "how much cutoff follows the note pitch"),
  },
  fenv: {
    attack: num(0.001, 5, 0.01, "seconds"),
    decay: num(0.01, 5, 0.3, "seconds"),
    sustain: num(0, 1, 0.5, "level"),
    release: num(0.01, 6, 0.3, "seconds"),
  },
  amp: {
    attack: num(0.001, 5, 0.01, "seconds"),
    decay: num(0.01, 5, 0.3, "seconds"),
    sustain: num(0, 1, 0.8, "level"),
    release: num(0.01, 6, 0.3, "seconds"),
  },
  lfo: {
    target: en(["none", "pitch", "cutoff", "amp"], "none", "modulation destination"),
    wave: en(["sine", "triangle", "square"], "sine", "LFO waveform"),
    rate: num(0.05, 20, 2, "Hz"),
    depth: num(0, 1, 0, "modulation depth"),
  },
  fx: {
    drive: num(0, 1, 0, "saturation"),
    delay: num(0, 0.9, 0, "delay mix"),
    delaytime: num(0.05, 1, 0.3, "delay time in seconds"),
    reverb: num(0, 1, 0, "reverb mix"),
  },
  note: {
    pitch: num(24, 96, 48, "MIDI note number"),
    length: num(0.05, 6, 1.5, "seconds the key is held"),
  },
};

export const SECTION_ORDER = Object.keys(PATCH_SCHEMA);

export type PatchValues = Record<string, Record<string, string | number>>;

export interface Patch {
  name: string;
  description: string;
  values: PatchValues;
}

export function defaultValues(): PatchValues {
  const v: PatchValues = {};
  for (const [s, params] of Object.entries(PATCH_SCHEMA)) {
    v[s] = {};
    for (const [p, def] of Object.entries(params)) v[s][p] = def.def;
  }
  return v;
}

export class PatchError extends Error {}

/** Validate and coerce one parameter value; throws PatchError on invalid input. */
export function coerce(section: string, param: string, raw: string | number): string | number {
  const sec = PATCH_SCHEMA[section];
  if (!sec) throw new PatchError(`unknown section "${section}"`);
  const def = sec[param];
  if (!def) throw new PatchError(`unknown parameter "${section}.${param}"`);
  if (def.kind === "enum") {
    const s = String(raw).trim().toLowerCase();
    if (!def.values.includes(s)) throw new PatchError(`${section}.${param} must be one of ${def.values.join("|")}`);
    return s;
  }
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n)) throw new PatchError(`${section}.${param} must be a number`);
  const clamped = Math.min(def.max, Math.max(def.min, n));
  return Math.round(clamped * 1000) / 1000;
}

export function parsePatch(text: string): Patch {
  const values = defaultValues();
  let name = "Untitled";
  let description = "";
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    if (t.startsWith("#")) {
      if (!description) description = t.replace(/^#+\s*/, "");
      return;
    }
    const m = /^patch\s+"([^"]*)"$/.exec(t);
    if (m) {
      name = m[1];
      return;
    }
    const [section, ...pairs] = t.split(/\s+/);
    if (!PATCH_SCHEMA[section]) throw new PatchError(`line ${i + 1}: unknown section "${section}"`);
    for (const pair of pairs) {
      const eq = pair.indexOf("=");
      if (eq <= 0) throw new PatchError(`line ${i + 1}: expected key=value, got "${pair}"`);
      const key = pair.slice(0, eq);
      try {
        values[section][key] = coerce(section, key, pair.slice(eq + 1));
      } catch (e) {
        throw new PatchError(`line ${i + 1}: ${(e as Error).message}`);
      }
    }
  });
  return { name, description, values };
}

export function serializePatch(p: Patch): string {
  const out: string[] = [];
  if (p.description) out.push(`# ${p.description}`);
  out.push(`patch "${p.name.replace(/"/g, "'")}"`);
  for (const s of SECTION_ORDER) {
    const pairs = Object.keys(PATCH_SCHEMA[s]).map((k) => `${k}=${p.values[s][k]}`);
    out.push(`${s} ${pairs.join(" ")}`);
  }
  return out.join("\n") + "\n";
}

/** A compact description of the schema, included in model prompts. */
export function schemaDoc(): string {
  return SECTION_ORDER.map((s) => {
    const params = Object.entries(PATCH_SCHEMA[s])
      .map(([k, d]) => (d.kind === "enum" ? `${k}=${d.values.join("|")}` : `${k}=${d.min}..${d.max} (${d.doc})`))
      .join(", ");
    return `${s}: ${params}`;
  }).join("\n");
}

/** tool_1 modify — apply r6 edits to r5, producing r7. Deterministic and range-checked. */
export function applyEdits(
  patchText: string,
  edits: PatchEdit[],
  newName?: string,
): { patch: string; applied: PatchEdit[]; rejected: string[] } {
  const p = parsePatch(patchText);
  const applied: PatchEdit[] = [];
  const rejected: string[] = [];
  for (const e of edits) {
    try {
      const v = coerce(e.section, e.param, e.value);
      p.values[e.section][e.param] = v;
      applied.push({ ...e, value: v });
    } catch (err) {
      rejected.push(`${e.section}.${e.param}=${e.value}: ${(err as Error).message}`);
    }
  }
  if (newName && newName !== p.name) {
    p.description = `${newName} — derived from the "${p.name}" preset`;
    p.name = newName;
  }
  return { patch: serializePatch(p), applied, rejected };
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#" };

export function noteToMidi(note: string): number | null {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(note.trim());
  if (!m) return null;
  let n = m[1].toUpperCase() + m[2];
  if (FLATS[n]) n = FLATS[n];
  const idx = NOTE_NAMES.indexOf(n);
  if (idx < 0) return null;
  return (Number(m[3]) + 1) * 12 + idx;
}

export function midiToNote(midi: number): string {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}
