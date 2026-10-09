// [tool_2 generate] vr_sanctuary_1 + utterance_1 → reply_1 (audio).
// Deterministic: the design marks this step as a tool, not a generative model, so replies come
// from a fixed set of supportive, reflective templates chosen by keyword rules, then spoken with
// the browser's speech synthesis.
import type { CompanionChoice, SanctuaryInfo } from '../../../shared/types.ts';

interface Rule {
  test: RegExp;
  replies: string[];
}

const CRISIS = /\b(suicid\w*|kill myself|end my life|end it all|hurt myself|self[- ]?harm|don'?t want to (live|be alive))\b/i;
const CRISIS_REPLY =
  "I'm really glad you told me. What you're feeling matters, and you deserve support from a real person right now. Please reach out to someone you trust, or contact your local emergency number or a crisis line. I'll stay here with you while you do.";

const RULES: Rule[] = [
  {
    test: /\b(hi|hello|hey|good (morning|evening|afternoon))\b/i,
    replies: ["Hello. I'm right here with you. Take your time.", "Hi. It's good to be here together. How are you feeling?"],
  },
  {
    test: /\b(breath\w*|calm down|relax)\b/i,
    replies: [
      "Let's breathe together. In slowly for four… hold for four… and out for six. Let's do that once more.",
      "Try placing a hand on your chest. Breathe in gently through your nose, and let it out slowly, longer than the in-breath.",
    ],
  },
  {
    test: /\b(anxi\w*|worr\w*|nervous|panic\w*|stress\w*|scared|afraid|overwhelm\w*)\b/i,
    replies: [
      "That sounds like a lot to carry. You're safe here. Can you notice three things you can see around you?",
      "It makes sense to feel that way. Let's slow down together. What feels most heavy right now?",
      "Worry can feel so loud. For this moment, there's nothing you need to solve. Just listen to the sounds around us.",
    ],
  },
  {
    test: /\b(sad|down|cry\w*|lonely|alone|hopeless|empty|miss\w*)\b/i,
    replies: [
      "I'm sorry you're feeling this way. You don't have to go through it alone; I'm right here.",
      "That sounds really hard. It's okay to feel sad. Would you like to tell me more about it?",
      "Thank you for sharing that with me. Being gentle with yourself is enough for now.",
    ],
  },
  {
    test: /\b(tired|exhausted|sleep\w*|drained|burn\w* out)\b/i,
    replies: [
      "You sound tired. Let yourself rest here for a while; there's nowhere else you need to be.",
      "Rest is allowed. Let your shoulders drop and let the sounds carry you for a moment.",
    ],
  },
  {
    test: /\b(angry|mad|frustrat\w*|annoy\w*|furious|irritat\w*)\b/i,
    replies: [
      "That frustration is valid. Let's let some of it out with a long, slow breath.",
      "It sounds like something really got to you. What happened?",
    ],
  },
  {
    test: /\b(thank\w*|better|good|okay|ok|fine|calm\w*)\b/i,
    replies: ["I'm glad. Stay as long as you like.", "That's lovely to hear. I'm happy to be here with you."],
  },
];

const REFLECT: Record<string, string> = {
  i: 'you', me: 'you', my: 'your', mine: 'yours', am: 'are', "i'm": "you're", myself: 'yourself',
  you: 'I', your: 'my', yours: 'mine', "you're": "I'm",
};

function reflect(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .split(/\s+/)
    .map((w) => REFLECT[w] ?? w)
    .join(' ');
}

const DEFAULTS = [
  (r: string) => `It sounds like ${r}. Tell me more, if you'd like.`,
  () => "I'm listening. Take all the time you need.",
  (r: string) => `So ${r}. How does that feel, sitting with it here?`,
  () => "Mm. Let's stay with that for a moment, together.",
];

export function respond(utterance: string, info: SanctuaryInfo, turnIndex: number): string {
  const text = utterance.trim();
  if (!text) return "I'm here whenever you're ready.";
  if (CRISIS.test(text)) return CRISIS_REPLY;
  for (const rule of RULES) if (rule.test.test(text)) return rule.replies[turnIndex % rule.replies.length];
  const short = text.split(/[.!?]/)[0].split(/\s+/).slice(0, 14).join(' ');
  void info; // the reply text does not depend on the companion; its voice does (see speak)
  return DEFAULTS[turnIndex % DEFAULTS.length](reflect(short));
}

const VOICE: Record<CompanionChoice, { pitch: number; rate: number }> = {
  cat: { pitch: 1.3, rate: 0.95 },
  dog: { pitch: 1.0, rate: 1.0 },
  rabbit: { pitch: 1.5, rate: 1.0 },
  bird: { pitch: 1.7, rate: 1.05 },
  fox: { pitch: 1.15, rate: 0.95 },
  turtle: { pitch: 0.7, rate: 0.8 },
  none: { pitch: 1.0, rate: 0.85 },
};

/** Speak reply_n aloud. Resolves when speech ends (or immediately if TTS is unavailable). */
export function speak(reply: string, info: SanctuaryInfo): Promise<void> {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  return new Promise((resolve) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(reply);
    Object.assign(u, VOICE[info.companion]);
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
