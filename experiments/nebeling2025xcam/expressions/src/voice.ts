// Process 4, [tool_1 extract]: spoken_command (language) -> voice_target (selection record).
import type { ShotAngle, ShotSide, ShotSize } from './camera';

export interface VoiceTarget {
  targets: string[]; // object ids
  shot: ShotSize;
  angle: ShotAngle;
  side: ShotSide;
  matched: string[]; // words that were understood (shown to the user)
}

export interface Nameable {
  id: string;
  aliases: string[];
  kind: string;
}

const SHOT_WORDS: [RegExp, ShotSize][] = [
  [/\b(close[\s-]?up|closeup|close|tight|face)\b/, 'close'],
  [/\b(medium|mid|waist|half)\b/, 'medium'],
  [/\b(wide|long|establishing|full|overview|whole|entire|everything)\b/, 'wide'],
];
const ANGLE_WORDS: [RegExp, ShotAngle][] = [
  [/\b(top[\s-]?down|bird'?s?[\s-]?eye|overhead|from the top)\b/, 'top'],
  [/\b(high[\s-]?angle|from above|above)\b/, 'high'],
  [/\b(low[\s-]?angle|from below|below)\b/, 'low'],
  [/\b(eye[\s-]?level)\b/, 'eye'],
];
const SIDE_WORDS: [RegExp, ShotSide][] = [
  [/\b(from behind|behind|from the back|back)\b/, 'back'],
  [/\b(from the left|left side|left)\b/, 'left'],
  [/\b(from the right|right side|right)\b/, 'right'],
  [/\b(from the front|front|facing)\b/, 'front'],
];
const GROUP = /\b(everyone|everybody|all of them|all|group|people|them all)\b/;

export function parseVoiceCommand(text: string, objects: Nameable[], previous?: VoiceTarget | null): VoiceTarget | null {
  const s = text.toLowerCase().replace(/[.,!?]/g, ' ');
  const matched: string[] = [];
  const targets: string[] = [];
  for (const o of objects) {
    for (const a of o.aliases) {
      if (new RegExp(`\\b${a}\\b`).test(s)) {
        if (!targets.includes(o.id)) targets.push(o.id);
        matched.push(a);
        break;
      }
    }
  }
  if (GROUP.test(s)) {
    for (const o of objects) if (o.kind === 'person' && !targets.includes(o.id)) targets.push(o.id);
    matched.push(s.match(GROUP)![0]);
  }
  const find = <T>(table: [RegExp, T][]): T | undefined => {
    for (const [re, val] of table) {
      const m = s.match(re);
      if (m) {
        matched.push(m[0]);
        return val;
      }
    }
    return undefined;
  };
  const shot = find(SHOT_WORDS);
  const angle = find(ANGLE_WORDS);
  const side = find(SIDE_WORDS);
  if (!targets.length && shot === undefined && angle === undefined && side === undefined) return null;
  const tg = targets.length ? targets : previous?.targets ?? [];
  if (!tg.length) {
    // no subject at all: whole scene
    for (const o of objects) if (o.kind === 'person') tg.push(o.id);
  }
  return {
    targets: tg,
    shot: shot ?? (tg.length > 1 ? 'wide' : previous && !targets.length ? previous.shot : 'medium'),
    angle: angle ?? (targets.length ? 'eye' : previous?.angle ?? 'eye'),
    side: side ?? (targets.length ? 'front' : previous?.side ?? 'front'),
    matched,
  };
}
