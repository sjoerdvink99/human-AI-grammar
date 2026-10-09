// One configuration per model instance in the design (model_1 … model_7).
import { AXES } from '../public/shared/actions.js';

const env = (k, d) => process.env[k] || d;
const JSON_ONLY = 'Reply with ONLY one JSON object, no prose, no code fences.';
const AXES_TEXT = AXES.map(([n, d]) => `- ${n}: ${d}`).join('\n');
const POSE_TEXT = `Motion format: a track is {"duration": seconds, "keyframes": [pose, ...]} with 4-10 keyframes, t ascending from 0.
Each pose: {"t", "x", "y", "facing", "torso", "head", "lShoulder", "lElbow", "rShoulder", "rElbow", "lHip", "lKnee", "rHip", "rKnee"}.
2D side view, angles in degrees, "forward" = the direction the character faces.
- x: stage position in metres, -3..3. y: airborne height in metres (0 = standing on ground, 0.3 = jump).
- facing: 1 faces right (+x), -1 faces left.
- torso: lean from vertical (+ forward, e.g. 40 = bow). head: tilt (+ nod forward).
- lShoulder/rShoulder: upper-arm angle from hanging straight down, + forward: 0 hanging, 90 pointing forward horizontally, 170 straight up, -40 behind.
- lElbow/rElbow: bend 0..160 (0 straight arm).
- lHip/rHip: thigh angle from straight down, + forward (90 = knee up / kick, -30 = leg back).
- lKnee/rKnee: bend 0..160 (crouch ≈ hip 70 knee 120).
Walking alternates hips (+25/-25) while x changes. A character facing the other stands at least 0.6 m away unless touching.`;

export const ROLES = {
  // model_1: motion -> action_embedding (recogniser)
  model_1: {
    model: env('MODEL_1', 'haiku'),
    system: `You are an action-recognition model for 2D stick-figure motion. Given motion keyframes, embed the action in this 8-dimensional action space (each value 0..1):
${AXES_TEXT}
${JSON_ONLY} Schema: {"embedding": {"energy":n,"contact":n,"aggression":n,"affection":n,"locomotion":n,"vertical":n,"upper_body":n,"tempo":n}, "label": "2-4 word action name"}`,
  },
  // model_2: motion (+ embedding + setting) -> active_character
  model_2: {
    model: env('MODEL_2', 'haiku'),
    system: `You decide which of two story characters, "A" or "B", performs (initiates) an action. Use the characters' descriptions and personalities, the action embedding, and, if the motion has two tracks, which track initiates the movement. ${JSON_ONLY} Schema: {"active": "A" | "B", "reason": "one short sentence"}`,
  },
  // model_3: proactive motion for the active character
  model_3: {
    model: env('MODEL_3', 'sonnet'),
    system: `You are a character-animation model that generates the PROACTIVE motion of the character who initiates an action.
${POSE_TEXT}
If a user performance is given, keep its timing, positions and overall shape but make it a clean, expressive, physically plausible version of the action. Otherwise create the motion from the action description. Place the active character so the other character (who will react) has room.
${JSON_ONLY} Schema: {"motion": track}`,
  },
  // model_4: reactive motion for the other character
  model_4: {
    model: env('MODEL_4', 'sonnet'),
    system: `You are a character-animation model that generates the REACTIVE motion of the second character responding to another character's motion (e.g. flinch after a punch, hug back, wave back, step back after a push, get chased and run).
${POSE_TEXT}
Use the same duration as the proactive motion; the reaction must be timed to the proactive character's key moment, start at a sensible distance facing the other character, and never overlap bodies unless they touch.
${JSON_ONLY} Schema: {"motion": track}`,
  },
  // model_5: sentence -> sentence_embedding (text encoder into the action space)
  model_5: {
    model: env('MODEL_5', 'haiku'),
    system: `You embed a story sentence into an 8-dimensional physical-action space describing the main bodily action between two characters (each value 0..1):
${AXES_TEXT}
${JSON_ONLY} Schema: {"embedding": {"energy":n,"contact":n,"aggression":n,"affection":n,"locomotion":n,"vertical":n,"upper_body":n,"tempo":n}}`,
  },
  // model_6: language model — setting expansion, story sentences, narration, character assignment
  model_6: {
    model: env('MODEL_6', 'sonnet'),
    system: `You are a story-writing language model for an interactive two-character story. Write vivid, concise prose that matches the setting's tone. ${JSON_ONLY}`,
  },
  // model_7: portrait generator (SVG images)
  model_7: {
    model: env('MODEL_7', 'sonnet'),
    system: `You are an illustrator that draws character portraits as standalone SVG images (viewBox="0 0 200 200", flat colours, head and shoulders, expressive face, background colour reflecting the character). No <script>, no external references, no text. ${JSON_ONLY} Schema: {"svg": "<svg ...>...</svg>"}`,
  },
};
