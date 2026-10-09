// tool_2 translate (part 2): render audio (r8) to a spectrogram image (r9), plus the STFT used by tool_3.
import zlib from "node:zlib";
import { SAMPLE_RATE } from "./synth.ts";

export const FFT_SIZE = 1024;
export const HOP = 256;

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const ai = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j + len / 2] = re[i + j] - ar;
        im[i + j + len / 2] = im[i + j] - ai;
        re[i + j] += ar;
        im[i + j] += ai;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Magnitude spectra, one Float64Array of FFT_SIZE/2 bins per frame. */
export function stft(samples: Float32Array): Float64Array[] {
  const frames: Float64Array[] = [];
  const win = new Float64Array(FFT_SIZE).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
  for (let start = 0; start + FFT_SIZE <= samples.length; start += HOP) {
    const re = new Float64Array(FFT_SIZE);
    const im = new Float64Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) re[i] = samples[start + i] * win[i];
    fft(re, im);
    const mag = new Float64Array(FFT_SIZE / 2);
    for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
    frames.push(mag);
  }
  return frames;
}

// Simple perceptual colour ramp (dark purple → orange → pale yellow).
const STOPS: [number, number, number][] = [
  [12, 8, 30],
  [70, 20, 110],
  [170, 45, 110],
  [240, 110, 60],
  [252, 230, 150],
];
function color(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((c) => Math.round(STOPS[i][c] + (STOPS[i + 1][c] - STOPS[i][c]) * f)) as [number, number, number];
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Log-frequency spectrogram (30 Hz – 16 kHz), dB scale with 80 dB range. */
export function spectrogramPng(samples: Float32Array, width = 600, height = 200): Buffer {
  const frames = stft(samples);
  const rgb = new Uint8Array(width * height * 3);
  const fMin = 30;
  const fMax = 16000;
  const binHz = SAMPLE_RATE / FFT_SIZE;
  for (let x = 0; x < width; x++) {
    const frame = frames[Math.min(frames.length - 1, Math.floor((x / width) * frames.length))];
    for (let y = 0; y < height; y++) {
      const fLo = fMin * Math.pow(fMax / fMin, (height - 1 - y) / height);
      const fHi = fMin * Math.pow(fMax / fMin, (height - y) / height);
      const b0 = Math.floor(fLo / binHz);
      const b1 = Math.max(b0, Math.floor(fHi / binHz));
      let m = 0;
      if (frame) for (let b = b0; b <= b1 && b < frame.length; b++) m = Math.max(m, frame[b]);
      const db = 20 * Math.log10(m / (FFT_SIZE / 4) + 1e-9);
      const [r, gg, bb] = color((db + 80) / 80);
      const o = (y * width + x) * 3;
      rgb[o] = r;
      rgb[o + 1] = gg;
      rgb[o + 2] = bb;
    }
  }
  return encodePng(width, height, rgb);
}
