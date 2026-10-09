import { emptySession, type Session } from './types';

/** Representations in process order. Used to invalidate what was derived from a regenerated artifact. */
const ORDER: (keyof Session)[] = [
  'nightmareText',
  'dreamScene',
  'dreamElements',
  'selectedElements',
  'initialEmotions',
  'associations',
  'wakingTriggers',
  'positiveSuggestions',
  'selectedChanges',
  'reprocessInstruction',
  'reprocessedEnding',
  'imagePrompts',
  'dreamImages',
  'imageFeedback',
  'chosenDreamImageId',
  'meditationText',
  'textReview',
  'reviewEmotions',
  'bookPages',
  'pictureBook',
];

/** Human-authored inputs that survive regeneration upstream (they are not derived from it). */
const KEEP: (keyof Session)[] = ['initialEmotions', 'associations', 'wakingTriggers', 'reprocessInstruction'];

/** Patch that resets every derived representation after `key`. */
export function clearAfter(key: keyof Session): Partial<Session> {
  const empty = emptySession() as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const k of ORDER.slice(ORDER.indexOf(key) + 1)) {
    if (!KEEP.includes(k)) patch[k] = empty[k];
  }
  return patch as Partial<Session>;
}

const KEY = 'dream-rescripting-session-v1';
export const loadSession = (): Session => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptySession(), ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return emptySession();
};
export const saveSession = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s));

/** Completion of each process's final state, used to unlock the processes that continue from it. */
export const progress = (s: Session) => {
  const p1 =
    !!s.dreamScene &&
    s.selectedElements.length > 0 &&
    s.initialEmotions.length > 0 &&
    !!s.associations.trim() &&
    !!s.wakingTriggers.trim();
  const p2 = p1 && s.dreamImages.length > 0 && !!s.reprocessedEnding;
  const p4 = p2 && !!s.meditationText && !!s.textReview?.approved;
  return { p1, p2, p4, p5: !!s.pictureBook };
};
