// tool_1 extract (process 4): spoken_command → voice_target. Pure and deterministic.
import type { VoiceTarget } from '../types';

export interface NamedObject {
  id: string;
  name: string;
  aliases: string[];
}

const VERBS: [VoiceTarget['verb'], RegExp][] = [
  ['release', /\b(release|stop (tracking|following)|let go|free (the )?camera|cancel)\b/],
  ['frame', /\b(frame|zoom (in )?on|close ?up( on)?|get (a )?shot of)\b/],
  ['focus', /\b(focus|rack focus|pull focus)\b/],
  ['target', /\b(target|track|follow|look at|point at|aim at|show( me)?|watch|turn to|go to|camera on)\b/],
];

const STOP = new Set(['the', 'a', 'an', 'on', 'at', 'to', 'camera', 'please', 'me', 'of', 'cam', 'and', 'now']);

export function normalize(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

const tokenSim = (a: string, b: string) => 1 - levenshtein(a, b) / Math.max(a.length, b.length);

/** Similarity of a phrase (name or alias) to the command text, 0..1+. */
export function phraseScore(text: string, phrase: string): number {
  const t = ` ${normalize(text)} `;
  const p = normalize(phrase);
  if (!p) return 0;
  if (t.includes(` ${p} `)) return 1 + p.length / 100; // exact phrase; prefer longer matches
  const words = t.trim().split(' ').filter((w) => !STOP.has(w));
  const pw = p.split(' ').filter((w) => !STOP.has(w));
  if (!pw.length || !words.length) return 0;
  // every phrase word must find a close word in the text (tolerates recognition errors like "chin" → "chen")
  let sum = 0;
  for (const w of pw) {
    const best = Math.max(...words.map((x) => tokenSim(w, x)));
    if (best < 0.6) return 0;
    sum += best;
  }
  return (sum / pw.length) * 0.95;
}

/** Parse a transcribed command into a verb and the named object. Returns null when nothing in the scene matches. */
export function parseCommand(text: string, objects: NamedObject[]): VoiceTarget | null {
  const t = normalize(text);
  if (!t) return null;
  let verb: VoiceTarget['verb'] = 'target';
  for (const [v, re] of VERBS) {
    if (re.test(t)) {
      verb = v;
      break;
    }
  }
  if (verb === 'release') return { objectId: '', objectName: '', verb, score: 1 };
  let best: VoiceTarget | null = null;
  for (const o of objects) {
    for (const phrase of [o.name, ...o.aliases]) {
      const s = phraseScore(t, phrase);
      if (s > 0.7 && (!best || s > best.score)) best = { objectId: o.id, objectName: o.name, verb, score: s };
    }
  }
  return best;
}
