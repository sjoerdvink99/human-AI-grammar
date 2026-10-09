import type { EventTag, Interval, Session } from '../../server/types.ts';

/** Seconds around a tagged action that define its interval (matches the 20-second excerpt). */
export const ACTION_HALF_WINDOW = 10;

export const WHOLE = (s: Session): Interval => ({ kind: 'whole', start: 0, end: s.duration ?? 0, label: 'Whole simulation' });

/** Phase tags mark the start of a phase; it lasts until the next phase tag or the end. */
export function phaseIntervals(s: Session): Interval[] {
  const ph = s.eventTags.filter((t) => t.kind === 'phase').sort((a, b) => a.t - b.t);
  const end = s.duration ?? Math.max(0, ...s.eventTags.map((t) => t.t));
  return ph.map((t, i) => ({ kind: 'phase', start: t.t, end: i + 1 < ph.length ? ph[i + 1].t : end, label: t.label, tagId: t.id }));
}

export function actionInterval(s: Session, t: EventTag): Interval {
  const dur = s.duration ?? t.t + ACTION_HALF_WINDOW;
  return {
    kind: 'action',
    start: Math.max(0, t.t - ACTION_HALF_WINDOW),
    end: Math.min(dur, t.t + ACTION_HALF_WINDOW),
    label: t.label,
    tagId: t.id,
  };
}

export const PHASE_COLORS = ['#ffe8cc', '#d3f9d8', '#ffe3e3', '#d0ebff', '#f3d9fa', '#fff3bf'];
