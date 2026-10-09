/**
 * timeline_n: the edited sequence. Every tool_1 modify stores a new version so
 * process 14 (Undo Timeline Edit) can restore the preceding configuration.
 */
import fs from 'node:fs';

export interface Clip {
  videoId: number;
  /** trim bounds as frame IDs (1 frame per second), inclusive */
  startFrame: number;
  endFrame: number;
}

export interface Timeline {
  clips: Clip[];
}

export interface TimelineVersion {
  timeline: Timeline;
  /** what produced this version, e.g. "Added 2 videos" */
  label: string;
}

const MAX_HISTORY = 100;

export class TimelineStore {
  private versions: TimelineVersion[] = [{ timeline: { clips: [] }, label: 'Empty timeline' }];

  constructor(private file?: string) {
    if (file && fs.existsSync(file)) this.versions = JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  get current(): Timeline {
    return this.versions[this.versions.length - 1].timeline;
  }

  get canUndo() {
    return this.versions.length > 1;
  }

  get lastLabel() {
    return this.versions[this.versions.length - 1].label;
  }

  private commit(next: Timeline, label: string): Timeline {
    this.versions.push({ timeline: structuredClone(next), label });
    if (this.versions.length > MAX_HISTORY) this.versions.splice(1, this.versions.length - MAX_HISTORY);
    this.persist();
    return this.current;
  }

  /** Process 8: add selected gallery videos (videos already included are skipped). */
  add(videos: { id: number; frameCount: number }[]): Timeline {
    const have = new Set(this.current.clips.map((c) => c.videoId));
    const added = videos.filter((v) => !have.has(v.id) && v.frameCount > 0);
    if (!added.length) return this.current;
    return this.commit(
      {
        clips: [
          ...this.current.clips,
          ...added.map((v) => ({ videoId: v.id, startFrame: 0, endFrame: v.frameCount - 1 })),
        ],
      },
      `Added ${added.length} video${added.length > 1 ? 's' : ''}`,
    );
  }

  /** Process 9 (storyboard) and process 10 (drag and drop): apply a new order of video IDs. */
  reorder(order: number[], label = 'Reordered clips'): Timeline {
    const byId = new Map(this.current.clips.map((c) => [c.videoId, c]));
    const seen = new Set<number>();
    const clips: Clip[] = [];
    for (const id of order) {
      const c = byId.get(id);
      if (c && !seen.has(id)) {
        clips.push(c);
        seen.add(id);
      }
    }
    // Clips omitted from the order are kept, at the end.
    for (const c of this.current.clips) if (!seen.has(c.videoId)) clips.push(c);
    if (clips.every((c, i) => c.videoId === this.current.clips[i].videoId)) return this.current;
    return this.commit({ clips }, label);
  }

  /** Processes 11 and 12: set the trim bounds of one clip. */
  setTrim(videoId: number, startFrame: number, endFrame: number, frameCount: number, label = 'Trimmed clip'): Timeline {
    const b = clampBounds(startFrame, endFrame, frameCount);
    const clips = this.current.clips.map((c) => (c.videoId === videoId ? { ...c, ...b } : c));
    if (!this.current.clips.some((c) => c.videoId === videoId)) throw new Error(`Video ${videoId} is not on the timeline`);
    return this.commit({ clips }, label);
  }

  /** Process 13: remove the selected clips. */
  remove(videoIds: number[]): Timeline {
    const rm = new Set(videoIds);
    const clips = this.current.clips.filter((c) => !rm.has(c.videoId));
    if (clips.length === this.current.clips.length) return this.current;
    const n = this.current.clips.length - clips.length;
    return this.commit({ clips }, `Removed ${n} clip${n > 1 ? 's' : ''}`);
  }

  /** Process 13: Clear All. */
  clear(): Timeline {
    if (!this.current.clips.length) return this.current;
    return this.commit({ clips: [] }, 'Cleared timeline');
  }

  /** Process 14: restore the preceding timeline version. */
  undo(): Timeline {
    if (this.canUndo) {
      this.versions.pop();
      this.persist();
    }
    return this.current;
  }

  /** Drop clips whose footage was deleted. */
  prune(validIds: Set<number>) {
    const clips = this.current.clips.filter((c) => validIds.has(c.videoId));
    if (clips.length !== this.current.clips.length) this.commit({ clips }, 'Removed deleted footage');
  }

  private persist() {
    if (this.file) fs.writeFileSync(this.file, JSON.stringify(this.versions));
  }
}

export function clampBounds(start: number, end: number, frameCount: number) {
  const max = Math.max(0, frameCount - 1);
  let s = Math.round(Math.min(Math.max(start, 0), max));
  let e = Math.round(Math.min(Math.max(end, 0), max));
  if (s > e) [s, e] = [e, s];
  return { startFrame: s, endFrame: e };
}
