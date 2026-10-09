/** Process 15: tool_3 execute — synthesize the edited video from the timeline. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FFMPEG, probe, run } from './ffmpeg.js';
import { FOOTAGE_DIR, getVideo, OUTPUT_DIR } from './store.js';
import { Timeline } from './timeline.js';

/** Returns the file name (in OUTPUT_DIR) of the edited video. Cached by timeline content. */
export async function synthesize(tl: Timeline): Promise<string> {
  const segments = tl.clips
    .map((c) => ({ c, v: getVideo(c.videoId) }))
    .filter((x) => x.v && x.v.status === 'ready');
  if (!segments.length) throw new Error('The timeline has no clips to play');

  const key = crypto.createHash('sha1').update(JSON.stringify(tl.clips)).digest('hex').slice(0, 12);
  const outName = `edit-${key}.mp4`;
  const out = path.join(OUTPUT_DIR, outName);
  if (fs.existsSync(out)) return outName;

  const args: string[] = ['-v', 'error', '-y'];
  const filters: string[] = [];
  let i = 0;
  for (const { c, v } of segments) {
    const file = path.join(FOOTAGE_DIR, v!.file);
    const { duration, hasAudio } = await probe(file);
    const start = c.startFrame;
    const end = Math.min(c.endFrame + 1, duration || c.endFrame + 1);
    args.push('-i', file);
    filters.push(
      `[${i}:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`,
    );
    if (hasAudio)
      filters.push(`[${i}:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo[a${i}]`);
    else filters.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${end - start}[a${i}]`);
    i++;
  }
  const concatIn = segments.map((_, k) => `[v${k}][a${k}]`).join('');
  filters.push(`${concatIn}concat=n=${segments.length}:v=1:a=1[outv][outa]`);
  args.push(
    '-filter_complex', filters.join(';'),
    '-map', '[outv]', '-map', '[outa]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-c:a', 'aac', '-movflags', '+faststart',
    out + '.tmp.mp4',
  );
  await run(FFMPEG, args);
  fs.renameSync(out + '.tmp.mp4', out);
  return outName;
}
