// Process 5: session + panorama_mode -> [tool compose] -> panoramic_mosaics*
// Frames are reprojected onto an equirectangular canvas using the recorded head pose.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { SessionStore } from "./recorder.ts";
import { FOCAL_PX, FRAME_HEIGHT, FRAME_WIDTH, type PanoramaMode, type PanoramicMosaic, type Session, type Vec3 } from "../shared/types.ts";
import { cameraBasis, dot, pixelToPano, type PanoMapping } from "../shared/geometry.ts";

export const WINDOW_SECONDS = 15;

export interface Segment {
  label: string;
  start: number;
  end: number;
}

export function segmentSession(s: Session, mode: PanoramaMode): Segment[] {
  if (mode === "window") {
    const out: Segment[] = [];
    for (let a = 0; a < s.duration; a += WINDOW_SECONDS) {
      const b = Math.min(s.duration, a + WINDOW_SECONDS);
      out.push({ label: `${fmt(a)}–${fmt(b)}`, start: a, end: b });
    }
    return out;
  }
  if (mode === "per_step") {
    const entries = s.perception.filter((e) => e.taskState).sort((a, b) => a.t - b.t);
    const out: Segment[] = [];
    for (const e of entries) {
      const st = e.taskState!;
      const label = st.currentStep > 0 ? `Step ${st.currentStep}: ${st.stepText}` : "Not started";
      const last = out[out.length - 1];
      if (last && last.label === label) continue;
      if (last) last.end = e.t;
      out.push({ label, start: out.length === 0 ? 0 : e.t, end: s.duration });
    }
    if (out.length) return out.filter((g) => g.end > g.start);
  }
  return [{ label: "Whole session", start: 0, end: s.duration }];
}

const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;

export async function composePanoramas(store: SessionStore, s: Session, mode: PanoramaMode): Promise<PanoramicMosaic[]> {
  const dir = path.join(store.dir(s.id), "panoramas", mode);
  const indexFile = path.join(dir, "index.json");
  if (fs.existsSync(indexFile)) return JSON.parse(fs.readFileSync(indexFile, "utf8"));
  fs.mkdirSync(dir, { recursive: true });
  const f = FOCAL_PX;
  const mosaics: PanoramicMosaic[] = [];
  const segments = segmentSession(s, mode);
  for (const [index, seg] of segments.entries()) {
    const frames = s.frames.filter((fr) => fr.t >= seg.start && fr.t < seg.end);
    if (!frames.length) continue;
    const stride = Math.max(1, Math.floor(frames.length / 60));
    const used = frames.filter((_, i) => i % stride === 0);
    // extent of all frame borders on the viewing sphere
    const border: [number, number][] = [];
    for (let k = 0; k <= 8; k++) border.push([(k / 8) * FRAME_WIDTH, 0], [(k / 8) * FRAME_WIDTH, FRAME_HEIGHT], [0, (k / 8) * FRAME_HEIGHT], [FRAME_WIDTH, (k / 8) * FRAME_HEIGHT]);
    const unit = { yawOrigin: 0, elevTop: 0, pxPerRad: 1 };
    const footprints = used.map((fr) => border.map(([u, v]) => pixelToPano(fr.pose, u, v, unit))); // [az, -el]
    const az = footprints.flat().map((p) => p[0]);
    const el = footprints.flat().map((p) => -p[1]);
    const mapping: PanoMapping = { yawOrigin: Math.min(...az), elevTop: Math.max(...el), pxPerRad: f };
    const width = Math.ceil((Math.max(...az) - mapping.yawOrigin) * f) + 1;
    const height = Math.ceil((mapping.elevTop - Math.min(...el)) * f) + 1;
    const out = Buffer.alloc(width * height * 3);
    for (let i = 0; i < out.length; i += 3) { out[i] = 0x1d; out[i + 1] = 0x22; out[i + 2] = 0x28; }

    // inverse-warp every frame onto the equirectangular canvas (later frames on top)
    for (const [n, fr] of used.entries()) {
      const { data } = await sharp(store.framePath(s.id, fr.i)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const { forward, right, up } = cameraBasis(fr.pose);
      const fp = footprints[n];
      const x0 = Math.max(0, Math.floor((Math.min(...fp.map((p) => p[0])) - mapping.yawOrigin) * f));
      const x1 = Math.min(width - 1, Math.ceil((Math.max(...fp.map((p) => p[0])) - mapping.yawOrigin) * f));
      const y0 = Math.max(0, Math.floor((mapping.elevTop + Math.min(...fp.map((p) => p[1]))) * f));
      const y1 = Math.min(height - 1, Math.ceil((mapping.elevTop + Math.max(...fp.map((p) => p[1]))) * f));
      for (let y = y0; y <= y1; y++) {
        const e = mapping.elevTop - y / f;
        const ce = Math.cos(e), se = Math.sin(e);
        for (let x = x0; x <= x1; x++) {
          const a = mapping.yawOrigin + x / f;
          const d: Vec3 = [Math.sin(a) * ce, se, Math.cos(a) * ce];
          const zc = dot(d, forward);
          if (zc <= 0) continue;
          const u = Math.round(FRAME_WIDTH / 2 + (f * dot(d, right)) / zc);
          const v = Math.round(FRAME_HEIGHT / 2 - (f * dot(d, up)) / zc);
          if (u < 0 || u >= FRAME_WIDTH || v < 0 || v >= FRAME_HEIGHT) continue;
          const si = (v * FRAME_WIDTH + u) * 3;
          const di = (y * width + x) * 3;
          out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2];
        }
      }
    }
    const file = path.join(dir, `${index}.png`);
    await sharp(out, { raw: { width, height, channels: 3 } }).png().toFile(file);
    mosaics.push({
      index, label: seg.label, start: seg.start, end: seg.end, width, height, ...mapping,
      url: `/api/sessions/${s.id}/panoramas/${mode}/${index}.png`,
    });
  }
  fs.writeFileSync(indexFile, JSON.stringify(mosaics));
  return mosaics;
}
