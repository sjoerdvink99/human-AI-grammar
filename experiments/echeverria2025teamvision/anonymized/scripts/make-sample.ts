// Generates a sample team session in data/sample/:
//   audio/<participant>.wav  — per-person speech synthesised with macOS `say` (r4)
//   audio/<participant>.json — sidecar transcript with exact timings (ground truth for model_1)
//   positions.csv            — indoor positions, 2 Hz (r6)
//   floorplan.svg            — 12 m × 8 m room (r9)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseWav } from '../src/server/tool1.ts';

const OUT = path.join(process.cwd(), 'data', 'sample');
const RATE = 16000;
const DURATION = 180;

const people: Record<string, { voice: string }> = {
  ana: { voice: 'Flo' },
  ben: { voice: 'Daniel' },
  chen: { voice: 'Eddy' },
  dee: { voice: 'Fred' },
};

// [time, speaker, text] — a simulated emergency-care team scenario
const script: [number, string, string][] = [
  [2, 'ana', 'Good morning everyone, thanks for coming in.'],
  [6, 'ben', 'Morning. Who is our patient today?'],
  [9, 'ana', 'Sixty two year old male, chest pain for about an hour.'],
  [14, 'ana', 'Ben, please take the airway. Chen, get the monitor on.'],
  [19, 'chen', 'Got it, attaching the leads now.'],
  [22, 'ben', 'Airway is clear, he is talking to me.'],
  [27, 'dee', 'Do you want me to start a line?'],
  [30, 'ana', 'Yes please, Dee, two large bore cannulas.'],
  [35, 'dee', 'Okay, going for the left arm first.'],
  [40, 'chen', 'Heart rate one hundred and ten, blood pressure ninety over sixty.'],
  [46, 'ana', 'Thank you. What is the oxygen saturation?'],
  [50, 'chen', 'Ninety one percent on room air.'],
  [54, 'ana', 'Ben, start oxygen at fifteen liters by mask.'],
  [58, 'ben', 'Copy that, oxygen going on.'],
  [63, 'dee', 'First line is in. Taking bloods now.'],
  [68, 'ana', 'Great work. Can someone get a twelve lead E C G?'],
  [72, 'chen', 'I will grab the machine from the corner.'],
  [80, 'ben', 'He says the pain is getting worse.'],
  [84, 'ana', 'Dee, please draw up morphine, two milligrams.'],
  [88, 'dee', 'Two milligrams of morphine, checking with you now.'],
  [93, 'ana', 'Confirmed, two milligrams.'],
  [98, 'chen', 'The E C G shows S T elevation in the inferior leads.'],
  [104, 'ana', 'Okay, this is a STEMI. Ben, call the cath lab.'],
  [109, 'ben', 'Calling them now.'],
  [113, 'dee', 'Should I give aspirin as well?'],
  [116, 'ana', 'Yes, three hundred milligrams of aspirin, chewed.'],
  [121, 'dee', 'Aspirin given at two minutes past.'],
  [126, 'ben', 'Cath lab is ready in ten minutes.'],
  [130, 'chen', 'Pressure dropping, eighty five over fifty.'],
  [134, 'ana', 'Let us give a small fluid bolus, two hundred and fifty mils.'],
  [139, 'dee', 'Fluids running.'],
  [145, 'ana', 'Quick summary everyone. Inferior STEMI, aspirin and morphine given, going to cath lab.'],
  [153, 'ben', 'I will prepare the transfer.'],
  [157, 'chen', 'Monitor is ready for transport.'],
  [162, 'ana', 'Any concerns before we move?'],
  [166, 'dee', 'No, all good from me.'],
  [169, 'ben', 'All good.'],
  [172, 'ana', 'Great teamwork, thank you all.'],
];

// waypoints [time, x, y] in metres; bed at (6,4)
const paths: Record<string, [number, number, number][]> = {
  ana: [[0, 10.5, 7], [8, 7.5, 5.5], [60, 7.5, 5.2], [70, 8.2, 6.2], [100, 7.4, 5.4], [150, 7.2, 5.0], [180, 7.0, 5.0]],
  ben: [[0, 11, 7.2], [10, 5.0, 3.0], [100, 5.0, 3.1], [106, 2.2, 6.6], [128, 2.3, 6.5], [135, 5.0, 3.0], [180, 5.4, 3.3]],
  chen: [[0, 10, 6.5], [15, 7.2, 2.6], [70, 7.0, 2.8], [76, 10.8, 1.2], [92, 7.5, 3.0], [150, 7.3, 2.7], [180, 7.0, 2.5]],
  dee: [[0, 11.3, 6.8], [25, 4.6, 5.0], [80, 4.7, 5.2], [86, 1.8, 1.6], [92, 4.6, 5.0], [180, 4.8, 4.9]],
};

function synth(voice: string, text: string): Float32Array {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'say-'));
  const aiff = path.join(tmp, 'u.aiff');
  const wav = path.join(tmp, 'u.wav');
  execFileSync('say', ['-v', voice, '-o', aiff, text]);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${RATE}`, '-c', '1', aiff, wav]);
  const pcm = parseWav(fs.readFileSync(wav));
  fs.rmSync(tmp, { recursive: true, force: true });
  return pcm.samples;
}

function writeWav(file: string, samples: Float32Array) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, buf);
}

function lerpPath(wp: [number, number, number][], t: number): [number, number] {
  for (let i = 1; i < wp.length; i++) {
    if (t <= wp[i][0]) {
      const [t0, x0, y0] = wp[i - 1];
      const [t1, x1, y1] = wp[i];
      const k = (t - t0) / Math.max(1e-6, t1 - t0);
      return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
    }
  }
  const last = wp[wp.length - 1];
  return [last[1], last[2]];
}

fs.mkdirSync(path.join(OUT, 'audio'), { recursive: true });
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;

for (const [p, { voice }] of Object.entries(people)) {
  const track = new Float32Array(DURATION * RATE).map(() => rnd() * 0.004); // faint room noise
  const segments: { start: number; end: number; text: string }[] = [];
  let cursor = 0;
  for (const [t, who, text] of script) {
    if (who !== p) continue;
    const start = Math.max(t, cursor);
    const s = synth(voice, text);
    const off = Math.round(start * RATE);
    for (let i = 0; i < s.length && off + i < track.length; i++) track[off + i] += s[i] * 0.8;
    const end = start + s.length / RATE;
    segments.push({ start: +start.toFixed(2), end: +end.toFixed(2), text });
    cursor = end + 0.3;
  }
  writeWav(path.join(OUT, 'audio', `${p}.wav`), track);
  fs.writeFileSync(path.join(OUT, 'audio', `${p}.json`), JSON.stringify(segments, null, 1));
  console.log(`audio ${p}: ${segments.length} utterances`);
}

const rows = ['time,participant,x,y'];
for (let t = 0; t <= DURATION; t += 0.5) {
  for (const p of Object.keys(people)) {
    const [x, y] = lerpPath(paths[p], t);
    rows.push(`${t.toFixed(1)},${p},${(x + rnd() * 0.12).toFixed(2)},${(y + rnd() * 0.12).toFixed(2)}`);
  }
}
fs.writeFileSync(path.join(OUT, 'positions.csv'), rows.join('\n'));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
<rect width="1200" height="800" fill="#f8fafc" stroke="#334155" stroke-width="8"/>
<g font-family="sans-serif" font-size="22" fill="#475569">
<rect x="520" y="330" width="160" height="140" rx="10" fill="#e2e8f0" stroke="#64748b" stroke-width="3"/><text x="568" y="408">Bed</text>
<rect x="120" y="100" width="140" height="110" fill="#fef3c7" stroke="#b45309" stroke-width="3"/><text x="128" y="160">Med cart</text>
<rect x="1010" y="60" width="140" height="110" fill="#e0f2fe" stroke="#0369a1" stroke-width="3"/><text x="1030" y="120">ECG</text>
<rect x="100" y="600" width="260" height="120" fill="#ede9fe" stroke="#6d28d9" stroke-width="3"/><text x="160" y="665">Phone desk</text>
<rect x="1080" y="640" width="120" height="160" fill="#dcfce7" stroke="#15803d" stroke-width="3"/><text x="1100" y="725">Door</text>
<rect x="840" y="560" width="130" height="90" fill="#fee2e2" stroke="#b91c1c" stroke-width="3"/><text x="852" y="612">Lead pos.</text>
</g></svg>`;
fs.writeFileSync(path.join(OUT, 'floorplan.svg'), svg);
console.log('sample written to', OUT);
