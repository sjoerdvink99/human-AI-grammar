// tool_3 extract: selected_events_1 (+ video_clips_1 timing) -> clip_times_1*
// Groups events that are close in video time into windows with a little lead-in and follow-through.
import type { ClipTime, GameEvent, VideoClip } from '../../shared/types.ts';

const LEAD = 2;
const TAIL = 3;
const MERGE_GAP = 10;
const MAX_LEN = 30;

export function extractClipTimes(events: GameEvent[], clips: VideoClip[]): ClipTime[] {
  if (!events.length) return clips.map((c) => ({ eventIds: [], videoStart: c.videoStart, videoEnd: Math.min(c.videoEnd, c.videoStart + MAX_LEN), period: c.period }));
  const out: ClipTime[] = [];
  for (const e of [...events].sort((a, b) => a.videoSec - b.videoSec)) {
    const last = out[out.length - 1];
    if (last && last.period === e.period && e.videoSec - LEAD - last.videoEnd <= MERGE_GAP && e.videoSec + TAIL - last.videoStart <= MAX_LEN) {
      last.videoEnd = e.videoSec + TAIL;
      last.eventIds.push(e.id);
    } else {
      out.push({ eventIds: [e.id], videoStart: e.videoSec - LEAD, videoEnd: e.videoSec + TAIL, period: e.period });
    }
  }
  return out;
}
