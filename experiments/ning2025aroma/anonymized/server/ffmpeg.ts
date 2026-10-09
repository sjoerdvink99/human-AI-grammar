import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

const FFMPEG = process.env.FFMPEG_BIN ?? (ffmpegPath as unknown as string);

export function ffmpeg(args: string[]): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(chunks), stderr }));
  });
}

export interface ProbeInfo {
  duration: number;
  hasAudio: boolean;
  hasVideo: boolean;
  hasSubtitles: boolean;
  tags: Record<string, string>;
}

/** Probe a media file by parsing `ffmpeg -i` output (ffprobe is not bundled). */
export async function probe(path: string): Promise<ProbeInfo> {
  const { stderr } = await ffmpeg(["-hide_banner", "-i", path]);
  const d = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
  const tags: Record<string, string> = {};
  const meta = stderr.split(/\n/);
  let inMeta = false;
  for (const line of meta) {
    if (/^\s{2}Metadata:/.test(line)) {
      inMeta = true;
      continue;
    }
    if (inMeta) {
      const m = line.match(/^\s{4}(\w+)\s*:\s*(.*)$/);
      if (m) {
        if (["title", "comment", "description", "artist", "synopsis"].includes(m[1])) tags[m[1]] = m[2].trim();
      } else inMeta = false;
    }
  }
  return {
    duration,
    hasAudio: /Stream #.*Audio:/.test(stderr),
    hasVideo: /Stream #.*Video:/.test(stderr),
    hasSubtitles: /Stream #.*Subtitle:/.test(stderr),
    tags,
  };
}
