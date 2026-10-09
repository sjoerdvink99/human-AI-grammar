// Representations from design.json, named after their identifiers (without version).

/** scene_spec: a structured specification combining all of the user's scene answers */
export interface SceneSpec {
  title: string;
  emotional_need: string;
  mood: string;
  environment: {
    setting: string;
    time_of_day: string;
    weather: string;
    key_elements: string[];
    colour_palette: string[];
  };
  soundscape: {
    description: string;
    elements: string[];
  };
  companion: {
    role: string;
    personality: string;
    appearance: string;
    voice: string;
  };
}

/** sound_prompt: a structured prompt for generating the ambient soundscape */
export interface SoundPrompt {
  description: string;
  mood: string;
  overall_intensity: number; // 0..1
  layers: { source: string; character: string; prominence: number }[]; // prominence 0..1
}

/** Synthesis recipe written by model_6, rendered deterministically into the soundscape clip */
export type SynthLayer =
  | { kind: "noise"; colour: "white" | "pink" | "brown"; gain: number; lowpass_hz: number; swell_rate_hz: number; swell_depth: number }
  | { kind: "drone"; freqs_hz: number[]; gain: number; waveform: "sine" | "triangle"; vibrato_hz: number }
  | { kind: "chirps"; gain: number; base_hz: number; spread_hz: number; per_minute: number; chirp_ms: number }
  | { kind: "drops"; gain: number; base_hz: number; per_minute: number }
  | { kind: "chimes"; gain: number; notes_hz: number[]; per_minute: number; decay_s: number };

export interface SynthRecipe {
  title: string;
  layers: SynthLayer[];
}

/** soundscape: the generated ambient sound clip */
export interface Soundscape {
  id: string;
  url: string;
  recipe: SynthRecipe;
  duration_s: number;
}

/** companion_choice */
export interface CompanionChoice {
  companion_id: string;
  reason: string;
}

export interface ChatTurn {
  speaker: "user" | "companion";
  text: string;
}
