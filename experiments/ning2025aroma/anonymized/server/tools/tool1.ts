// tool_1: deterministic extract (demux) and compose steps.
import fs from "node:fs/promises";
import path from "node:path";
import { ffmpeg, probe } from "../ffmpeg.ts";
import type {
  AudioTrack,
  ContainerText,
  FrameCaption,
  IndexSegment,
  MatchedContext,
  SpeechSegment,
  VideoAsset,
  VideoIndex,
} from "../types.ts";

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const ts = (s: number) => s.toFixed(1);

/** Parse SRT or WebVTT text into cues. */
export function parseSubtitles(src: string): Cue[] {
  const cues: Cue[] = [];
  const toSec = (t: string) => {
    const p = t.replace(",", ".").split(":").map(Number);
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  };
  for (const block of src.replace(/\r/g, "").split(/\n\n+/)) {
    const m = block.match(/((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)[^\n]*\n([\s\S]*)/);
    if (!m) continue;
    const text = m[3].replace(/<[^>]+>/g, "").replace(/\n/g, " ").trim();
    if (text) cues.push({ start: toSec(m[1]), end: toSec(m[2]), text });
  }
  return cues;
}

/** r2 is stored as plain text: header tag lines then one "[start-end] text" line per cue. */
export function cuesFromContainerText(r2: ContainerText): Cue[] {
  const cues: Cue[] = [];
  for (const line of r2.split("\n")) {
    const m = line.match(/^\[(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (m) cues.push({ start: Number(m[1]), end: Number(m[2]), text: m[3] });
  }
  return cues;
}

/** [tool_1 extract]: r1 → r2 (container text) + r3 (audio track). */
export async function extractTracks(r1: VideoAsset, workDir: string, sidecarSubtitles?: string): Promise<{ r2: ContainerText; r3: AudioTrack; duration: number; title: string }> {
  const info = await probe(r1.path);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(info.tags)) lines.push(`${k}: ${v}`);
  let cues: Cue[] = [];
  if (info.hasSubtitles) {
    const { stdout, code } = await ffmpeg(["-hide_banner", "-loglevel", "error", "-i", r1.path, "-map", "0:s:0", "-f", "srt", "-"]);
    if (code === 0) cues = parseSubtitles(stdout.toString("utf8"));
  }
  if (!cues.length && sidecarSubtitles) cues = parseSubtitles(sidecarSubtitles);
  for (const c of cues) lines.push(`[${ts(c.start)}-${ts(c.end)}] ${c.text}`);

  const audioPath = path.join(workDir, "audio.wav");
  let hasAudio = false;
  if (info.hasAudio) {
    const { code } = await ffmpeg(["-y", "-hide_banner", "-loglevel", "error", "-i", r1.path, "-vn", "-ac", "1", "-ar", "16000", audioPath]);
    hasAudio = code === 0;
  }
  return {
    r2: lines.join("\n"),
    r3: { path: audioPath, hasAudio },
    duration: info.duration,
    title: info.tags.title || r1.filename.replace(/\.[^.]+$/, ""),
  };
}

/** [tool_1 compose]: r2 + r5* + r6* → r7 (video index). Segments are the intervals between keyframes. */
export function composeIndex(args: {
  videoId: string;
  title: string;
  duration: number;
  r2: ContainerText;
  r5: FrameCaption[];
  r6: SpeechSegment[];
}): VideoIndex {
  const { r5, r6, duration } = args;
  const cues = cuesFromContainerText(args.r2);
  const frames = [...r5].sort((a, b) => a.t - b.t);
  const bounds = frames.length ? frames.map((f) => f.t) : [0];
  bounds[0] = 0;
  const segments: IndexSegment[] = bounds.map((start, i) => {
    const end = i + 1 < bounds.length ? bounds[i + 1] : Math.max(duration, start + 0.1);
    // assign each speech segment / cue to the index segment containing its midpoint
    const last = i === bounds.length - 1;
    const pick = <T extends { start: number; end: number }>(items: T[]) =>
      items.filter((it) => {
        const mid = (it.start + it.end) / 2;
        return (mid >= start || i === 0) && (mid < end || last);
      });
    const speech = [...new Set(pick(r6).map((s) => s.text.trim()))].join(" ");
    const subtitles = [...new Set(pick(cues).map((c) => c.text))].join(" ");
    return { index: i, start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), speech, visual: frames[i]?.caption ?? "", subtitles };
  });
  const containerText = args.r2
    .split("\n")
    .filter((l) => !l.startsWith("["))
    .join("\n");
  return { videoId: args.videoId, title: args.title, duration, containerText, segments };
}

export function segmentLine(s: IndexSegment): string {
  const parts = [`Segment ${s.index} (${ts(s.start)}s–${ts(s.end)}s)`];
  if (s.visual) parts.push(`shows: ${s.visual}`);
  if (s.speech) parts.push(`narration: "${s.speech}"`);
  else if (s.subtitles) parts.push(`subtitles: "${s.subtitles}"`);
  return parts.join("; ");
}

/** [tool_1 compose]: r15 + r16 + r17 → r18 (the composed answer prompt). */
export function composeAnswerPrompt(r15: string, r16: string, r17: MatchedContext): string {
  const out: string[] = [];
  out.push(`The person asked (by voice): "${r15}"`);
  out.push(`Question type: ${r16}.`);
  if (r17.currentSegment) out.push(`They are currently at:\n${segmentLine(r17.currentSegment)}`);
  if (r17.segments.length) out.push(`Relevant parts of the video:\n${r17.segments.map(segmentLine).join("\n")}`);
  if (r17.latestScene) {
    out.push(`Latest snapshot of their workspace (${r17.latestScene.at}): ${r17.latestScene.description}`);
    if (r17.latestScene.evaluation) {
      const e = r17.latestScene.evaluation;
      out.push(`Progress judgement: status ${e.status}; ${e.matches}${e.issues.length ? `; issues: ${e.issues.join("; ")}` : ""}`);
    }
  }
  if (r17.progressSummary) out.push(`Session so far: ${r17.progressSummary}`);
  out.push(
    `Answer the question in at most 3 short spoken sentences, using only the information above. If the video does not cover it, say so and give the safest general advice. Mention timestamps only if they help the person find the moment.`,
  );
  return out.join("\n\n");
}

export async function readText(p: string): Promise<string | undefined> {
  try {
    return await fs.readFile(p, "utf8");
  } catch {
    return undefined;
  }
}
