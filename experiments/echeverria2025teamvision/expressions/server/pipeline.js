// Orchestrates processes 3–8 over a session's state.
import fs from 'node:fs/promises';
import path from 'node:path';
import { extractSpeechActivity } from './tools/speech.js';
import {
  extractPriorityBehaviours, translatePriorityChart, composeWardMap,
  extractSpeakingInteractions, translateSociogram, extractCodeCooccurrences,
  translateCommunicationNetwork, clipToInterval, parsePositionCsv, nursesOf,
} from './tools/analytics.js';
import { callModel, transcribe } from './model.js';
import { loadSession, sessionDir, updateSession } from './store.js';

/** speech_codes_1 scheme: the fixed category set for model_2 assign. */
export const SPEECH_CODE_SCHEME = [
  { code: 'Task allocation', def: 'Assigning, delegating or claiming a task or role ("Can you get the obs?", "I\'ll do the IV").' },
  { code: 'Information sharing', def: 'Reporting observations, vital signs, patient history or status to the team.' },
  { code: 'Escalation', def: 'Calling for help, a doctor, a MET/rapid-response call, or raising concern to a senior.' },
  { code: 'Clinical decision', def: 'Proposing or deciding on a treatment, intervention or plan.' },
  { code: 'Patient communication', def: 'Speaking directly to the patient or a relative (reassurance, explanation, questions to them).' },
  { code: 'Closed-loop confirmation', def: 'Acknowledging, repeating back or confirming that an instruction was heard or done.' },
  { code: 'Question', def: 'Asking a team member for information or clarification (not a task request).' },
  { code: 'Other', def: 'Anything that fits none of the above.' },
];
const CODES = new Set(SPEECH_CODE_SCHEME.map((c) => c.code));
export const VISUAL_IDS = ['priority_chart', 'ward_map', 'sociogram', 'communication_network'];

// ---------- inputs ----------

async function readPositions(s) {
  if (!s.files.positions) return null;
  return parsePositionCsv(await fs.readFile(path.join(sessionDir(s.id), s.files.positions), 'utf8'));
}
async function readLayoutImage(s) {
  if (!s.files.layoutImage) return null;
  const f = s.files.layoutImage;
  const mime = f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return { mime, base64: (await fs.readFile(path.join(sessionDir(s.id), f))).toString('base64') };
}
async function readAudio(s) {
  return Promise.all(s.files.audio.map(async (a) => ({ nurse: a.nurse, file: path.join(sessionDir(s.id), a.file), buffer: await fs.readFile(path.join(sessionDir(s.id), a.file)) })));
}

function setStatus(s, p, state, message = '') {
  s.status[p] = { state, message, at: new Date().toISOString() };
}

async function withStatus(id, p, fn) {
  await updateSession(id, (s) => setStatus(s, p, 'running'));
  try {
    const r = await fn();
    return r;
  } catch (e) {
    await updateSession(id, (s) => setStatus(s, p, 'error', e.message));
    throw e;
  }
}

// ---------- P3 ----------
export async function runP3(id) {
  return withStatus(id, 'p3', async () => {
    const s = await loadSession(id);
    if (!s.files.audio.length) throw new Error('Upload at least one audio stream first');
    const speechActivity = extractSpeechActivity(await readAudio(s));
    await updateSession(id, (x) => {
      x.derived.speechActivity = speechActivity;
      setStatus(x, 'p3', 'done', `${speechActivity.length} speech segments`);
    });
  });
}

// ---------- P4 ----------
export async function runP4(id) {
  return withStatus(id, 'p4', async () => {
    const s = await loadSession(id);
    const pos = await readPositions(s);
    if (!pos) throw new Error('Upload position data first');
    const rows = extractPriorityBehaviours(pos, s.layout);
    const svg = translatePriorityChart(rows, s.layout, null);
    await updateSession(id, (x) => {
      x.derived.priorityBehaviours = rows;
      x.derived.visuals.v1.priority_chart = svg;
      x.duration = Math.max(x.duration || 0, ...pos.map((r) => r.t));
      setStatus(x, 'p4', 'done', `${rows.length} nurse × zone rows`);
    });
  });
}

// ---------- P5 ----------
export async function runP5(id) {
  return withStatus(id, 'p5', async () => {
    const s = await loadSession(id);
    const pos = await readPositions(s);
    if (!pos) throw new Error('Upload position data first');
    if (!s.derived.speechActivity) throw new Error('Run process 3 (speech activity) first');
    const svg = composeWardMap(pos, s.derived.speechActivity, s.layout, await readLayoutImage(s), null);
    await updateSession(id, (x) => {
      x.derived.visuals.v1.ward_map = svg;
      setStatus(x, 'p5', 'done', 'ward map composed');
    });
  });
}

// ---------- P6 ----------
export async function runP6(id) {
  return withStatus(id, 'p6', async () => {
    const s = await loadSession(id);
    const pos = await readPositions(s);
    if (!pos) throw new Error('Upload position data first');
    if (!s.derived.speechActivity) throw new Error('Run process 3 (speech activity) first');
    const inter = extractSpeakingInteractions(pos, s.derived.speechActivity);
    const svg = translateSociogram(inter, s.derived.speechActivity, nursesOf(pos, s.derived.speechActivity), null);
    await updateSession(id, (x) => {
      x.derived.speakingInteractions = inter;
      x.derived.visuals.v1.sociogram = svg;
      setStatus(x, 'p6', 'done', `${inter.length} directed ties`);
    });
  });
}

// ---------- P7 ----------

/** model_2 prompt: built only from transcripts_1* (the preceding state). */
export function buildCodingPrompt(batch) {
  const scheme = SPEECH_CODE_SCHEME.map((c) => `- "${c.code}": ${c.def}`).join('\n');
  const lines = batch.map((u) => JSON.stringify({ id: u.id, speaker: u.nurse, time: u.start, text: u.text })).join('\n');
  return `Assign exactly one communication code to each utterance from a nursing team simulation.

Coding scheme (use these exact strings):
${scheme}

Utterances (JSON lines, in time order; speakers are nurses wearing lapel microphones):
${lines}

Return ONLY a JSON object of the form {"codes":[{"id":"<utterance id>","code":"<one code from the scheme>"}]} with one entry per utterance, in the same order. No commentary.`;
}

/** Validate a model_2 reply against the batch and the fixed scheme. */
export function validateCodes(reply, batch) {
  const list = Array.isArray(reply) ? reply : reply?.codes;
  if (!Array.isArray(list)) return { ok: [], missing: batch.map((u) => u.id), errors: ['reply has no "codes" array'] };
  const ids = new Set(batch.map((u) => u.id));
  const ok = new Map(), errors = [];
  for (const c of list) {
    if (!c || !ids.has(c.id)) { errors.push(`unknown id ${c?.id}`); continue; }
    if (!CODES.has(c.code)) { errors.push(`invalid code "${c.code}" for ${c.id}`); continue; }
    ok.set(c.id, c.code);
  }
  return { ok: [...ok].map(([utteranceId, code]) => ({ utteranceId, code })), missing: batch.filter((u) => !ok.has(u.id)).map((u) => u.id), errors };
}

/** [model_2 assign] transcripts_1* -> speech_codes_1* (batched, validated, one retry for invalid items). */
export async function assignSpeechCodes(transcripts, { batchSize = 40, onProgress = () => {} } = {}) {
  const out = [];
  const failed = [];
  for (let i = 0; i < transcripts.length; i += batchSize) {
    let batch = transcripts.slice(i, i + batchSize);
    for (let attempt = 0; attempt < 2 && batch.length; attempt++) {
      let v;
      try {
        v = validateCodes(await callModel({ role: 'model_2', prompt: buildCodingPrompt(batch) }), batch);
      } catch (e) {
        v = { ok: [], missing: batch.map((u) => u.id), errors: [e.message] };
      }
      out.push(...v.ok);
      batch = batch.filter((u) => v.missing.includes(u.id));
      if (attempt === 1) failed.push(...batch.map((u) => ({ id: u.id, errors: v.errors })));
    }
    onProgress(Math.min(transcripts.length, i + batchSize), transcripts.length);
  }
  return { speechCodes: out, failed };
}

export async function runP7(id) {
  return withStatus(id, 'p7', async () => {
    const s = await loadSession(id);
    if (!s.files.audio.length) throw new Error('Upload at least one audio stream first');
    // [model_1 translate]
    const transcripts = [];
    const backends = new Set();
    for (const a of s.files.audio) {
      const r = await transcribe(path.join(sessionDir(id), a.file));
      backends.add(r.backend);
      r.segments.forEach((seg, k) => seg.text && transcripts.push({ id: `${a.nurse}-${k + 1}`, nurse: a.nurse, ...seg }));
    }
    transcripts.sort((x, y) => x.start - y.start);
    await updateSession(id, (x) => {
      x.derived.transcripts = transcripts;
      x.derived.speechCodes = null;
      setStatus(x, 'p7', 'running', `transcribed ${transcripts.length} utterances (${[...backends].join(', ')}); coding…`);
    });
    // [model_2 assign]~
    const { speechCodes, failed } = await assignSpeechCodes(transcripts, {
      onProgress: (done, total) => updateSession(id, (x) => setStatus(x, 'p7', 'running', `coding utterances ${done}/${total}…`)),
    });
    // [tool_2 extract] + [tool_2 translate]
    const cooc = extractCodeCooccurrences(transcripts, speechCodes);
    const svg = translateCommunicationNetwork(cooc, SPEECH_CODE_SCHEME, null);
    await updateSession(id, (x) => {
      x.derived.speechCodes = speechCodes;
      x.derived.codeCooccurrences = cooc;
      x.derived.visuals.v1.communication_network = svg;
      setStatus(x, 'p7', failed.length ? 'warning' : 'done',
        `${transcripts.length} utterances (${[...backends].join(', ')}), ${speechCodes.length} coded${failed.length ? `, ${failed.length} could not be coded` : ''}`);
    });
  });
}

/** Run every tool process whose inputs are present; P7 only if requested (it calls the model). */
export async function runTools(id) {
  const s = await loadSession(id);
  const errors = [];
  const tryRun = async (fn) => { try { await fn(id); } catch (e) { errors.push(e.message); } };
  if (s.files.audio.length) await tryRun(runP3);
  if (s.files.positions) {
    await tryRun(runP4);
    if (s.files.audio.length) { await tryRun(runP5); await tryRun(runP6); }
  }
  return errors;
}

// ---------- P8: [tool_2 select] ----------

/** interval_1 -> priority_chart_2 + ward_map_2 + sociogram_2 + communication_network_2 + video_excerpt_1 */
export async function selectInterval(id, interval) {
  const s = await loadSession(id);
  const iv = { start: Math.max(0, +interval.start), end: +interval.end, source: interval.source || 'brush', label: interval.label || '' };
  if (!(iv.end > iv.start)) throw new Error('Interval end must be after start');
  const pos = (await readPositions(s)) || [];
  const speech = s.derived.speechActivity || [];
  const transcripts = s.derived.transcripts || [];
  const clip = clipToInterval({ positionData: pos, speechActivity: speech, transcripts }, iv);
  const v2 = { interval: iv };
  if (s.derived.visuals.v1.priority_chart) v2.priority_chart = translatePriorityChart(extractPriorityBehaviours(clip.positionData, s.layout), s.layout, iv);
  if (s.derived.visuals.v1.ward_map) v2.ward_map = composeWardMap(clip.positionData, clip.speechActivity, s.layout, await readLayoutImage(s), iv);
  if (s.derived.visuals.v1.sociogram) {
    v2.sociogram = translateSociogram(extractSpeakingInteractions(clip.positionData, clip.speechActivity), clip.speechActivity, nursesOf(pos, speech), iv);
  }
  if (s.derived.visuals.v1.communication_network) {
    const ids = new Set(clip.transcripts.map((u) => u.id));
    const codes = (s.derived.speechCodes || []).filter((c) => ids.has(c.utteranceId));
    v2.communication_network = translateCommunicationNetwork(extractCodeCooccurrences(clip.transcripts, codes), SPEECH_CODE_SCHEME, iv);
  }
  const videoExcerpt = s.files.video
    ? { src: `/api/sessions/${id}/files/video`, start: Math.max(0, iv.start + (s.videoOffset || 0)), end: iv.end + (s.videoOffset || 0) }
    : null;
  await updateSession(id, (x) => {
    x.derived.visuals.v2 = v2;
    x.derived.videoExcerpt = videoExcerpt;
  });
  return { v2, videoExcerpt };
}
