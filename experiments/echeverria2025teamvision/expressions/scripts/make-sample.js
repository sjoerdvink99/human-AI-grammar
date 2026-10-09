// Generates a demo session: a 6-minute ward simulation with 4 nurses and a deteriorating patient in Bed 1.
// Audio is real synthesized speech (macOS `say`) placed on per-nurse lapel-mic tracks with noise and crosstalk;
// a sidecar transcript is written next to each WAV for the default speech-to-text backend (see server/model.js).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readWav, writeWav } from '../server/tools/wav.js';
import { emptySession, saveSession, sessionDir } from '../server/store.js';

const SR = 16000, DURATION = 360;
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

const layout = {
  width: 16, height: 10,
  zones: [
    { id: 'bed1', name: 'Bed 1 (priority)', x: 0.5, y: 0.5, w: 4, h: 3.5, priority: true },
    { id: 'bed2', name: 'Bed 2', x: 6, y: 0.5, w: 4, h: 3.5, priority: false },
    { id: 'bed3', name: 'Bed 3', x: 11.5, y: 0.5, w: 4, h: 3.5, priority: false },
    { id: 'bed4', name: 'Bed 4', x: 0.5, y: 6, w: 4, h: 3.5, priority: false },
    { id: 'station', name: "Nurses' station", x: 6, y: 6.5, w: 4, h: 3, priority: false },
    { id: 'meds', name: 'Medication room', x: 11.5, y: 6.5, w: 4, h: 3, priority: false },
  ],
};
const zone = (id) => layout.zones.find((z) => z.id === id);

const NURSES = ['RN1', 'RN2', 'RN3', 'RN4'];
const VOICES = { RN1: 'Samantha', RN2: 'Daniel', RN3: 'Karen', RN4: 'Moira' };

// [time, zone] waypoints per nurse
const PLAN = {
  RN1: [[0, 'station'], [62, 'bed1'], [228, 'station'], [246, 'bed1'], [318, 'station']],
  RN2: [[0, 'station'], [64, 'bed2'], [128, 'bed1'], [320, 'station']],
  RN3: [[0, 'station'], [66, 'bed3'], [140, 'station'], [258, 'bed1'], [322, 'station']],
  RN4: [[0, 'station'], [68, 'bed4'], [172, 'meds'], [204, 'bed1'], [324, 'station']],
};

const SCRIPT = [
  [3, 'RN1', "Okay everyone, let's start handover. I'll take bed one, Mister Jones, day two after bowel surgery."],
  [12, 'RN2', 'Bed two is stable, obs were normal at six.'],
  [18, 'RN3', 'Bed three is waiting for a chest x-ray, she is on two litres of oxygen.'],
  [26, 'RN4', 'Bed four needs her antibiotics at eight, I will draw them up.'],
  [33, 'RN1', 'Great. RN2, can you take bed two and help me if I call?'],
  [40, 'RN2', 'Yes, I will take bed two and keep an eye out.'],
  [46, 'RN3', 'Any concerns about Mister Jones overnight?'],
  [51, 'RN1', 'He was a bit more drowsy and his urine output dropped.'],
  [57, 'RN4', 'Okay, got it. Bed four and meds for me.'],
  [70, 'RN1', 'Good morning Mister Jones, I am going to check your blood pressure.'],
  [78, 'RN2', 'Morning, how did you sleep? Any pain today?'],
  [86, 'RN3', 'Hello, I am just going to check your oxygen saturation.'],
  [95, 'RN4', 'Hi there, I will be giving you your antibiotics shortly.'],
  [106, 'RN1', 'Mister Jones, can you squeeze my hand? Can you hear me?'],
  [118, 'RN1', 'His blood pressure is eighty over fifty and heart rate is one twenty.'],
  [124, 'RN1', 'RN2, I need help in bed one, he is deteriorating.'],
  [131, 'RN2', 'Coming. What do you need?'],
  [135, 'RN1', 'Can you get a full set of obs while I check his airway?'],
  [142, 'RN2', 'Okay, doing obs now.'],
  [147, 'RN3', 'Should I call the medical emergency team?'],
  [152, 'RN1', 'Yes, RN3, please call a MET now and bring the trolley.'],
  [158, 'RN3', 'Calling the MET now.'],
  [163, 'RN2', 'Respiratory rate is twenty eight, sats are ninety one percent on room air.'],
  [170, 'RN1', 'Let us sit him up and put him on oxygen, eight litres via mask.'],
  [176, 'RN2', 'Eight litres via mask, oxygen is on.'],
  [181, 'RN3', 'Hello, this is ward six, I need a MET call to bed one please, patient hypotensive.'],
  [192, 'RN4', 'Do we need fluids drawn up?'],
  [197, 'RN1', 'Yes, bring a litre of saline and a giving set please.'],
  [206, 'RN4', 'Here is the saline, I will prime the line.'],
  [213, 'RN1', 'Mister Jones, you are okay, we are giving you some oxygen and fluids.'],
  [221, 'RN2', 'Blood pressure now eighty five over fifty five.'],
  [230, 'RN1', 'I will grab his chart and the medication history from the station.'],
  [236, 'RN3', 'The MET is on the way, about two minutes.'],
  [242, 'RN4', 'Line is primed, fluids are running.'],
  [250, 'RN1', 'Fluids running, thank you.'],
  [262, 'RN3', 'MET is here. Who is giving handover?'],
  [267, 'RN1', 'I will. This is Mister Jones, day two after bowel surgery, hypotensive and tachycardic for ten minutes.'],
  [281, 'RN2', 'His sats are up to ninety five percent on eight litres.'],
  [288, 'RN4', 'He has had about two hundred mils of saline so far.'],
  [296, 'RN1', 'Thanks team, that was good teamwork.'],
  [305, 'RN3', 'Should we document the MET call now?'],
  [311, 'RN1', 'Yes, RN3 can you start the documentation and I will stay with him.'],
  [328, 'RN2', 'I will go back to check on bed two.'],
  [334, 'RN4', 'I will finish the antibiotics for bed four.'],
  [342, 'RN3', 'Okay, documentation done, I will update the family.'],
];

function synth(text, voice) {
  const f = path.join(os.tmpdir(), `say-${process.pid}-${Math.round(rand() * 1e9)}.wav`);
  const args = voice ? ['-v', voice] : [];
  try {
    execFileSync('say', [...args, '-o', f, `--data-format=LEI16@${SR}`, text]);
  } catch {
    execFileSync('say', ['-o', f, `--data-format=LEI16@${SR}`, text]);
  }
  return f;
}

async function main() {
  const s = emptySession('Demo — deteriorating patient (Bed 1)');
  const dir = sessionDir(s.id);
  await fs.mkdir(path.join(dir, 'audio'), { recursive: true });

  // ---- audio ----
  const tracks = Object.fromEntries(NURSES.map((n) => [n, new Float32Array(DURATION * SR)]));
  const transcripts = Object.fromEntries(NURSES.map((n) => [n, []]));
  let haveSay = true;
  try { execFileSync('which', ['say']); } catch { haveSay = false; }
  const lastEnd = {};
  for (const [t0, nurse, text] of SCRIPT) {
    let samples;
    if (haveSay) {
      const f = synth(text, VOICES[nurse]);
      samples = readWav(await fs.readFile(f)).samples;
      await fs.unlink(f);
    } else {
      // fallback: modulated tone bursts of plausible length
      const len = Math.round(text.split(' ').length * 0.33 * SR);
      samples = new Float32Array(len).map((_, i) => 0.25 * Math.sin((2 * Math.PI * 180 * i) / SR) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 4 * i) / SR)));
    }
    const t = Math.max(t0, (lastEnd[nurse] || 0) + 0.5);
    const start = Math.round(t * SR);
    for (let i = 0; i < samples.length && start + i < DURATION * SR; i++) {
      tracks[nurse][start + i] += samples[i] * 0.8;
      for (const o of NURSES) if (o !== nurse) tracks[o][start + i] += samples[i] * 0.03; // crosstalk
    }
    const end = t + samples.length / SR;
    lastEnd[nurse] = end;
    transcripts[nurse].push({ start: +t.toFixed(2), end: +end.toFixed(2), text });
    process.stdout.write('.');
  }
  for (const n of NURSES) {
    const tr = tracks[n];
    for (let i = 0; i < tr.length; i++) tr[i] += gauss() * 0.002;
    await fs.writeFile(path.join(dir, 'audio', `${n}.wav`), writeWav(tr, SR));
    await fs.writeFile(path.join(dir, 'audio', `${n}.json`), JSON.stringify(transcripts[n], null, 1));
    s.files.audio.push({ nurse: n, file: path.join('audio', `${n}.wav`) });
  }

  // ---- positions (1 Hz, walking at 1.2 m/s, jitter) ----
  const rows = ['t,nurse,x,y'];
  for (const n of NURSES) {
    const plan = PLAN[n];
    const spot = (zid) => { const z = zone(zid); return { x: z.x + z.w * (0.25 + 0.5 * rand()), y: z.y + z.h * (0.25 + 0.5 * rand()) }; };
    let cur = spot(plan[0][1]);
    let target = cur, k = 1;
    let anchor = cur;
    for (let t = 0; t <= DURATION; t++) {
      if (k < plan.length && t >= plan[k][0]) { target = spot(plan[k][1]); k++; }
      const dx = target.x - cur.x, dy = target.y - cur.y, d = Math.hypot(dx, dy);
      if (d > 1.2) cur = { x: cur.x + (dx / d) * 1.2, y: cur.y + (dy / d) * 1.2 };
      else { cur = target; if (rand() < 0.08) { anchor = spot(plan[k - 1][1]); target = { x: (cur.x + anchor.x) / 2, y: (cur.y + anchor.y) / 2 }; } }
      rows.push(`${t},${n},${(cur.x + gauss() * 0.12).toFixed(2)},${(cur.y + gauss() * 0.12).toFixed(2)}`);
    }
  }
  await fs.writeFile(path.join(dir, 'positions.csv'), rows.join('\n'));
  s.files.positions = 'positions.csv';

  // ---- ward layout ----
  const px = 50;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width * px} ${layout.height * px}" font-family="Helvetica, Arial, sans-serif">
<rect width="100%" height="100%" fill="#fbfbf8" stroke="#555" stroke-width="4"/>`;
  for (const z of layout.zones) {
    svg += `<rect x="${z.x * px}" y="${z.y * px}" width="${z.w * px}" height="${z.h * px}" fill="${z.priority ? '#fdecea' : '#eef2f8'}" stroke="#8b95a5" stroke-width="2" rx="6"/>`;
    if (z.id.startsWith('bed')) svg += `<rect x="${(z.x + z.w / 2 - 0.5) * px}" y="${(z.y + 0.6) * px}" width="${1 * px}" height="${2 * px}" fill="#fff" stroke="#8b95a5" stroke-width="2" rx="4"/><rect x="${(z.x + z.w / 2 - 0.4) * px}" y="${(z.y + 0.7) * px}" width="${0.8 * px}" height="${0.4 * px}" fill="#dfe5ee"/>`;
    if (z.id === 'station') svg += `<rect x="${(z.x + 0.5) * px}" y="${(z.y + 1.2) * px}" width="${3 * px}" height="${0.8 * px}" fill="#d9cbb3" stroke="#8b95a5"/>`;
    svg += `<text x="${(z.x + 0.15) * px}" y="${(z.y + 0.45) * px}" font-size="16" fill="#4a5262">${z.name}</text>`;
  }
  svg += `<text x="${8 * px}" y="${5.3 * px}" font-size="16" text-anchor="middle" fill="#9aa3b2">corridor</text></svg>`;
  await fs.writeFile(path.join(dir, 'ward_layout.svg'), svg);
  s.files.layoutImage = 'ward_layout.svg';
  s.layout = layout;
  s.duration = DURATION;
  s.clock = { startedAt: null, offset: DURATION };

  // a few seeded teacher tags so the debrief can be explored straight away
  const seeded = [[2, 'Handover'], [119, 'Patient deteriorates'], [152, 'Call for help / MET'], [197, 'Medication'], [262, 'Handover'], [296, 'Good teamwork']];
  s.eventTags = seeded.map(([t, tag], i) => ({ id: `demo${i + 1}`, t, tag, author: 'teacher (demo seed)', createdAt: new Date().toISOString() }));
  s.observationNotes = [
    { id: 'note1', t: 119, tagId: 'demo2', text: 'RN1 noticed drowsiness at 1:46 but took ~20 s before calling for help.', createdAt: new Date().toISOString() },
    { id: 'note2', t: 152, tagId: 'demo3', text: 'RN3 proactively suggested the MET call — good speaking up.', createdAt: new Date().toISOString() },
  ];
  await saveSession(s);
  console.log(`\nDemo session ${s.id} written to ${dir}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
