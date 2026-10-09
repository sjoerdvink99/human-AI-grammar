// Records dragged symbol motion at FPS. Used for user_motion (processes 3, 7) and motion revision (process 9).
import { useCallback, useRef, useState } from 'react';
import { CharId, CHAR_IDS, FPS, Point, Track } from '../shared/types.ts';

export interface RecordingOptions {
  start: Record<CharId, Point>;
  /** tracks replayed while recording (previous pass, or the recorded segment being revised) */
  fixed?: Partial<Record<CharId, Track>>;
  maxFrames: number;
}

export interface RecordingResult {
  tracks: Record<CharId, Track>;
  dragged: CharId[];
  /** frame at which each dragged character was first grabbed */
  from: Partial<Record<CharId, number>>;
}

export function useRecorder(onFinish: (r: RecordingResult) => void) {
  const opts = useRef<RecordingOptions | null>(null);
  const timer = useRef<number | null>(null);
  const pointers = useRef(new Map<number, CharId>());
  const pointerPos = useRef<Partial<Record<CharId, Point>>>({});
  const tracks = useRef<Record<CharId, Track>>({ A: [], B: [] });
  const from = useRef<Partial<Record<CharId, number>>>({});
  const frame = useRef(0);
  const [live, setLive] = useState<Record<CharId, Point> | null>(null);
  const [armed, setArmed] = useState(false);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    const result: RecordingResult = {
      tracks: tracks.current,
      dragged: CHAR_IDS.filter((c) => from.current[c] !== undefined),
      from: from.current,
    };
    opts.current = null;
    pointers.current.clear();
    setArmed(false);
    setLive(null);
    if (frame.current <= 1) result.dragged = [];
    finishRef.current(result);
  }, []);

  const tick = useCallback(() => {
    const o = opts.current;
    if (!o) return;
    const f = frame.current;
    const held = new Set(pointers.current.values());
    const now = {} as Record<CharId, Point>;
    for (const c of CHAR_IDS) {
      const t = tracks.current[c];
      let p: Point;
      if (held.has(c)) p = pointerPos.current[c]!;
      else if (from.current[c] !== undefined) p = t[t.length - 1];
      else if (o.fixed?.[c]?.length) p = o.fixed[c]![Math.min(f, o.fixed[c]!.length - 1)];
      else p = t.length ? t[t.length - 1] : o.start[c];
      t.push({ ...p });
      now[c] = p;
    }
    frame.current = f + 1;
    setLive(now);
    if (held.size === 0 || frame.current >= o.maxFrames) stop();
  }, [stop]);

  /** Arm a recording session; it starts ticking on the first drag. */
  const arm = useCallback((o: RecordingOptions) => {
    opts.current = o;
    tracks.current = { A: [], B: [] };
    from.current = {};
    frame.current = 0;
    setArmed(true);
    setLive({ ...o.start });
  }, []);

  const disarm = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    opts.current = null;
    setArmed(false);
    setLive(null);
  }, []);

  const dragStart = useCallback(
    (c: CharId, pointerId: number, p: Point) => {
      if (!opts.current) return;
      pointers.current.set(pointerId, c);
      pointerPos.current[c] = p;
      if (from.current[c] === undefined) from.current[c] = frame.current;
      if (timer.current === null) {
        tick();
        timer.current = window.setInterval(tick, 1000 / FPS);
      }
    },
    [tick],
  );

  const dragMove = useCallback((pointerId: number, p: Point) => {
    const c = pointers.current.get(pointerId);
    if (c) pointerPos.current[c] = p;
  }, []);

  const dragEnd = useCallback((pointerId: number) => {
    pointers.current.delete(pointerId);
  }, []);

  return { arm, disarm, armed, live, dragStart, dragMove, dragEnd, recording: timer.current !== null };
}
