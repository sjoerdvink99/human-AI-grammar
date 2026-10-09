// Model steps of design.json. One prompt per operation, built only from the representations in the preceding state.
import { callModel } from "./llm.ts";
import { parsePatch, schemaDoc, noteToMidi, midiToNote, PatchError, serializePatch } from "../shared/patch.ts";
import {
  SOUND_CATEGORIES,
  SPEC_SCALES,
  type LibraryPreset,
  type PatchEdit,
  type Phrases,
  type ReferenceStyle,
  type SoundSpec,
  type Suggestion,
} from "../shared/types.ts";

// ---------- r3 validation (enforced where r3 is produced) ----------

export function validateSpec(raw: Partial<SoundSpec>): SoundSpec {
  const clamp01 = (x: unknown, d: number) => {
    const n = Number(x);
    return Number.isFinite(n) ? Math.round(Math.min(1, Math.max(0, n)) * 100) / 100 : d;
  };
  const category = SOUND_CATEGORIES.includes(raw.category as never) ? (raw.category as SoundSpec["category"]) : "pad";
  const midi = noteToMidi(String(raw.note ?? ""));
  const note = midi === null ? "C3" : midiToNote(Math.min(96, Math.max(24, midi)));
  const dur = Number(raw.duration);
  const spec: SoundSpec = {
    name: String(raw.name ?? "").trim().slice(0, 40) || "Untitled sound",
    category,
    note,
    duration: Number.isFinite(dur) ? Math.round(Math.min(6, Math.max(0.05, dur)) * 100) / 100 : 1.5,
    brightness: 0,
    warmth: 0,
    attack: 0,
    release: 0,
    movement: 0,
    noisiness: 0,
    tags: (Array.isArray(raw.tags) ? raw.tags : [])
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8),
    notes: String(raw.notes ?? "").slice(0, 500),
  };
  for (const k of SPEC_SCALES) spec[k] = clamp01(raw[k], 0.5);
  return spec;
}

function validatePhrases(raw: unknown): Phrases {
  const list = (Array.isArray(raw) ? raw : []).map((p) => String(p).trim()).filter((p) => p.length > 0 && p.length < 200);
  if (list.length === 0) throw new Error("model returned no descriptive phrases");
  return list.slice(0, 6);
}

const SPEC_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    category: { type: "string", enum: [...SOUND_CATEGORIES] },
    note: { type: "string", description: "scientific pitch, e.g. C3" },
    duration: { type: "number" },
    brightness: { type: "number" },
    warmth: { type: "number" },
    attack: { type: "number" },
    release: { type: "number" },
    movement: { type: "number" },
    noisiness: { type: "number" },
    tags: { type: "array", items: { type: "string" } },
    notes: { type: "string" },
  },
  required: ["name", "category", "note", "duration", "brightness", "warmth", "attack", "release", "movement", "noisiness", "tags", "notes"],
};

const PHRASES_SCHEMA = { type: "array", items: { type: "string" }, minItems: 3, maxItems: 5 };

const SPEC_GUIDE = `A sound spec has: name (short title), category (${SOUND_CATEGORIES.join("|")}), note (pitch to audition, e.g. C3),
duration (seconds the key is held, 0.05-6), six scales from 0 to 1 — brightness (dark→bright), warmth (thin→full low end),
attack (instant→very slow fade-in), release (short→very long tail), movement (static→strongly modulated), noisiness (pure tone→mostly noise) —
tags (a few adjectives) and notes (anything else the user asked for).`;

const MODEL_1_SYSTEM =
  "You are model_1, an expert synthesizer sound designer inside a sound-design tool. You translate between how people describe sounds and concrete synthesizer settings. Always answer with the requested JSON only.";

function libraryList(library: LibraryPreset[]): string {
  return library.map((p) => `- ${p.id}: ${p.name} — ${p.description}`).join("\n");
}

// ---------- model_1 expand: r1 + r2* → r3 + r4* ----------

export async function expand(request: string, library: LibraryPreset[]): Promise<{ spec: SoundSpec; phrases: Phrases }> {
  if (!request.trim()) throw new Error("Describe the sound you want first.");
  const out = await callModel<{ spec: Partial<SoundSpec>; phrases: string[] }>({
    role: "model_1",
    system: MODEL_1_SYSTEM,
    prompt: `The user described a sound they want:
"""${request.slice(0, 2000)}"""

The tool can start from these presets in its library (for orientation about what the synth can do):
${libraryList(library)}

Expand the request into:
1. spec — a structured sound spec. ${SPEC_GUIDE}
   Infer reasonable values for anything the user did not say.
2. phrases — 3 to 5 short, concrete descriptive phrases of the target sound (timbre, envelope, texture, use), each under 15 words.`,
    schema: {
      type: "object",
      properties: { spec: SPEC_SCHEMA, phrases: PHRASES_SCHEMA },
      required: ["spec", "phrases"],
    },
  });
  return { spec: validateSpec(out.spec), phrases: validatePhrases(out.phrases) };
}

// ---------- model_1 generate: r3_2 (+ r13*) + r4_1 → r4_2 ----------

export async function describe(spec: SoundSpec, previous: Phrases, suggestions: Suggestion[] = []): Promise<Phrases> {
  const out = await callModel<{ phrases: string[] }>({
    role: "model_1",
    system: MODEL_1_SYSTEM,
    prompt: `The user edited the sound spec. Write fresh descriptive phrases that match the edited spec.

Edited spec (authoritative):
${JSON.stringify(spec, null, 2)}

Spec scales: ${SPEC_GUIDE}

Previous phrases (may be outdated):
${previous.map((p) => `- ${p}`).join("\n") || "(none)"}
${
  suggestions.length
    ? `\nThe spec was adjusted after comparing with a reference sound; these suggestions were on the table:\n${suggestions
        .map((s) => `- ${s.field}: ${s.current} → ${s.suggested} (${s.reason})`)
        .join("\n")}\n`
    : ""
}
Return 3 to 5 short, concrete phrases (each under 15 words).`,
    schema: { type: "object", properties: { phrases: PHRASES_SCHEMA }, required: ["phrases"] },
  });
  return validatePhrases(out.phrases);
}

// ---------- model_2 match: r3 + r4* + r2* → r5 ----------

export async function match(
  spec: SoundSpec,
  phrases: Phrases,
  library: LibraryPreset[],
): Promise<{ preset: LibraryPreset; reason: string }> {
  const ids = library.map((p) => p.id);
  try {
    const out = await callModel<{ presetId: string; reason: string }>({
      role: "model_2",
      system:
        "You are model_2, a retrieval model. You only choose: given a target sound and a catalogue, return the id of the single catalogue entry that is the best starting point. Never invent ids.",
      prompt: `Target sound spec:
${JSON.stringify(spec)}

Target description:
${phrases.map((p) => `- ${p}`).join("\n")}

Catalogue of preset patches:
${library.map((p) => `### ${p.id}\n${p.text}`).join("\n")}

Pick the preset that needs the fewest changes to reach the target (category and envelope shape matter most, then timbre). Give the reason in one short sentence.`,
      schema: {
        type: "object",
        properties: { presetId: { type: "string", enum: ids }, reason: { type: "string" } },
        required: ["presetId", "reason"],
      },
    });
    const preset = library.find((p) => p.id === out.presetId);
    if (preset) return { preset, reason: String(out.reason).slice(0, 300) };
  } catch (e) {
    console.warn("model_2 failed, using lexical fallback:", (e as Error).message);
  }
  // Fallback: lexical overlap between target text and preset descriptions.
  const words = new Set(
    [spec.category, ...spec.tags, ...phrases].join(" ").toLowerCase().split(/\W+/).filter((w) => w.length > 2),
  );
  let best = library[0];
  let bestScore = -1;
  for (const p of library) {
    const score = `${p.id} ${p.name} ${p.description}`
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => words.has(w)).length;
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  return { preset: best, reason: "Matched by keyword overlap (model_2 unavailable)." };
}

// ---------- model_1 generate: r3 + r4* + r5 (+ r13*) → r6 ----------

export async function planEdits(
  spec: SoundSpec,
  phrases: Phrases,
  preset: string,
  suggestions: Suggestion[] = [],
): Promise<PatchEdit[]> {
  const out = await callModel<{ edits: PatchEdit[] }>({
    role: "model_1",
    system: MODEL_1_SYSTEM,
    prompt: `Adjust a starting preset so that it realises the target sound.

Target spec:
${JSON.stringify(spec, null, 2)}
(${SPEC_GUIDE})

Target description:
${phrases.map((p) => `- ${p}`).join("\n")}
${
  suggestions.length
    ? `\nFeedback from comparing the previous version with a reference sound (the user adopted the suggestions that are reflected in the target spec; ignore the others):\n${suggestions
        .map((s) => `- ${s.field} ${s.current} → ${s.suggested}: ${s.reason}`)
        .join("\n")}\n`
    : ""
}
Starting preset (SynthPatch language):
${preset}

SynthPatch parameters (section: param=range):
${schemaDoc()}

Return a list of parameter edits {section, param, value, reason}. Only list parameters that change.
Always set note.pitch to the MIDI number of ${spec.note} (${noteToMidi(spec.note)}) and note.length to ${spec.duration}.
Keep reasons under 12 words.`,
    schema: {
      type: "object",
      properties: {
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              section: { type: "string" },
              param: { type: "string" },
              value: { type: ["number", "string"] },
              reason: { type: "string" },
            },
            required: ["section", "param", "value", "reason"],
          },
        },
      },
      required: ["edits"],
    },
  });
  const edits = (Array.isArray(out.edits) ? out.edits : []).slice(0, 40).map((e) => ({
    section: String(e.section).toLowerCase(),
    param: String(e.param).toLowerCase(),
    value: e.value,
    reason: String(e.reason ?? "").slice(0, 120),
  }));
  // Guarantee that the audition note follows r3.
  const has = (s: string, p: string) => edits.some((e) => e.section === s && e.param === p);
  if (!has("note", "pitch")) edits.push({ section: "note", param: "pitch", value: noteToMidi(spec.note) ?? 48, reason: "audition note from spec" });
  if (!has("note", "length")) edits.push({ section: "note", param: "length", value: spec.duration, reason: "note length from spec" });
  return edits;
}

// ---------- model_3 generate: r3 + r10 (+ r7) → r11 ----------
// No audio-generation model is available locally, so model_3 composes an independent reference patch
// which this step renders straight to audio; only the audio (r11) leaves the step.

const STYLE_HINT: Record<ReferenceStyle, string> = {
  faithful: "an idealised, faithful rendition of the spec",
  brighter: "a brighter, more open take on the spec",
  darker: "a darker, more muted take on the spec",
  punchier: "a punchier take with faster attack and tighter tail",
  softer: "a softer, gentler take with slower attack and smoother tone",
  wilder: "a wilder take with more movement, modulation and grit",
};

export async function generateReferencePatch(spec: SoundSpec, style: ReferenceStyle, current: string): Promise<string> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ patch: string }>({
      role: "model_3",
      system:
        "You are model_3, a reference-sound generator. You design reference sounds from scratch to show the user what their target could sound like. You write complete SynthPatch programs.",
      prompt: `Design ${STYLE_HINT[style]}.

Target spec:
${JSON.stringify(spec, null, 2)}
(${SPEC_GUIDE})

The user's current patch, for context only — design your own from scratch, do not just copy it:
${current}

SynthPatch language: first line "# description", then 'patch "Name"', then one line per section with key=value pairs.
Sections and parameter ranges:
${schemaDoc()}
note.pitch must be ${noteToMidi(spec.note)} and note.length ${spec.duration}.
${lastError ? `\nYour previous attempt failed to parse: ${lastError}\n` : ""}
Return {"patch": "<the full SynthPatch text>"}.`,
      schema: { type: "object", properties: { patch: { type: "string" } }, required: ["patch"] },
    });
    try {
      const p = parsePatch(String(out.patch));
      p.values.note.pitch = noteToMidi(spec.note) ?? 48;
      p.values.note.length = spec.duration;
      return serializePatch(p);
    } catch (e) {
      if (!(e instanceof PatchError)) throw e;
      lastError = e.message;
    }
  }
  throw new Error(`model_3 produced an invalid patch: ${lastError}`);
}
