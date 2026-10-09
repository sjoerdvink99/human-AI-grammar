// Process 1 — Extract video-recipe knowledge (browser half).
// tool_1 extract: video upload, audio-track decoding, transcription
// tool_2 extract: keyframe per transcript sentence (scene/stability detection)
// The model steps (model_1, model_2) and tool_1 compose run on the server.
import { api, get } from './api.js';

const SR = 16000;
const $ = (s) => document.querySelector(s);

const STEPS = [
  ['upload', 'Upload video (video_recipe)'],
  ['tool1', 'tool_1 extract: audio track and transcript sentences'],
  ['tool2', 'tool_2 extract: key frame for each sentence'],
  ['model1', 'model_1 extract: describe cooking steps and ingredients in key frames'],
  ['model2', 'model_2 extract: describe environmental sounds'],
  ['compose', 'tool_1 compose: recipe knowledge (JSON)'],
];

function renderSteps() {
  $('#prep-steps').innerHTML = STEPS.map(([k, l]) => `<li id="ps-${k}" data-s="todo">${l}<span class="detail"></span></li>`).join('');
}
function mark(k, s, detail = '') {
  const li = $(`#ps-${k}`);
  li.dataset.s = s;
  li.querySelector('.detail').textContent = detail ? ` — ${detail}` : '';
}

export function initPrepare({ onRecipeReady }) {
  $('#prep-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter; btn.disabled = true;
    renderSteps();
    $('#prep-result').innerHTML = '';
    let current = 'upload';
    try {
      const file = $('#prep-video').files[0];
      const capFile = $('#prep-captions').files[0];
      const title = $('#prep-title').value.trim();

      // ---- video_recipe_1
      mark('upload', 'run');
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
      const { id } = await api(`/api/recipes?title=${encodeURIComponent(title)}&ext=${ext}`, { raw: file, headers: { 'Content-Type': 'application/octet-stream' } });
      mark('upload', 'done');

      // ---- tool_1 extract → transcript_1 + recipe_audio_1
      current = 'tool1'; mark('tool1', 'run', 'decoding audio');
      const recipe_audio = await tool1_extractAudio(file).catch(() => null); // null: no decodable audio track
      let body;
      if (capFile) {
        body = { captions: await capFile.text() };
      } else if (!recipe_audio) {
        throw new Error('The video has no decodable audio track; add a captions file.');
      } else {
        mark('tool1', 'run', 'transcribing speech with Whisper in the browser (first run downloads the model)');
        body = { cues: await tool1_transcribe(recipe_audio, (m) => mark('tool1', 'run', m)) };
      }
      body.duration = recipe_audio ? recipe_audio.length / SR : null;
      const { transcript } = await api(`/api/recipes/${id}/transcript`, { body });
      mark('tool1', 'done', `${transcript.length} sentences`);

      // ---- tool_2 extract → keyframes_1*
      current = 'tool2'; mark('tool2', 'run');
      const frames = await tool2_extractKeyframes(file, transcript, (d, n) => mark('tool2', 'run', `${d}/${n}`));
      await api(`/api/recipes/${id}/keyframes`, { body: { frames } });
      mark('tool2', 'done', `${frames.length} key frames`);

      // ---- model_1 extract~ → visual_descriptions_1*
      current = 'model1'; mark('model1', 'run');
      const poll = setInterval(async () => {
        const { state } = await get(`/api/recipes/${id}`).catch(() => ({ state: {} }));
        if (state?.progress?.startsWith('visual ')) mark('model1', 'run', `batch ${state.progress.slice(7)}`);
        if (state?.progress?.startsWith('sound ')) mark('model2', 'run', `batch ${state.progress.slice(6)}`);
      }, 2000);
      try {
        await api(`/api/recipes/${id}/visual`, { body: {} });
        mark('model1', 'done');

        // ---- model_2 extract~ → sound_descriptions_1*
        current = 'model2';
        if (recipe_audio) {
          mark('model2', 'run', 'computing spectrograms');
          const segments = soundSegments(recipe_audio, transcript);
          mark('model2', 'run');
          await api(`/api/recipes/${id}/sound`, { body: { segments } });
          mark('model2', 'done');
        } else mark('model2', 'done', 'skipped: the video has no audio track');
      } finally { clearInterval(poll); }

      // ---- tool_1 compose → recipe_knowledge_1
      current = 'compose'; mark('compose', 'run');
      const { recipe_knowledge } = await api(`/api/recipes/${id}/compose`, { body: { title } });
      mark('compose', 'done');
      renderRecipe(recipe_knowledge);
      onRecipeReady?.(id);
    } catch (e) {
      console.error(e);
      mark(current, 'err', e.message);
    } finally { btn.disabled = false; }
  });
}

/** recipe_audio_1: mono 16 kHz samples of the video's audio track. */
export async function tool1_extractAudio(file) {
  const buf = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, SR, SR);
  const audio = await ctx.decodeAudioData(buf);
  const out = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const d = audio.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / audio.numberOfChannels;
  }
  return out;
}

/** transcript cues via in-browser Whisper (transformers.js), used when no captions are given. */
async function tool1_transcribe(samples, onMsg) {
  const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1');
  const asr = await pipeline('automatic-speech-recognition', 'Xenova/whisper-base.en', {
    progress_callback: (p) => { if (p.status === 'progress') onMsg(`downloading model ${Math.round(p.progress || 0)}%`); },
  });
  onMsg('transcribing…');
  const r = await asr(samples, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true });
  const dur = samples.length / SR;
  return (r.chunks || []).map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? dur, text: c.text.trim() })).filter((c) => c.text);
}

// ------------------------------------------------------------------ tool_2

const seek = (v, t) => new Promise((r) => { v.addEventListener('seeked', r, { once: true }); v.currentTime = t; });

/**
 * keyframes_1*: for each sentence, sample candidate frames across its span and keep
 * the one that is sharpest and most stable (least change to neighbouring samples),
 * which avoids blurry motion and scene-cut frames.
 */
export async function tool2_extractKeyframes(file, transcript, onProgress) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = URL.createObjectURL(file);
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('The browser cannot decode this video.')); });
  const small = Object.assign(document.createElement('canvas'), { width: 96, height: 54 });
  const sctx = small.getContext('2d', { willReadFrequently: true });
  const W = 640, H = Math.round(640 * (v.videoHeight / v.videoWidth || 9 / 16));
  const big = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const bctx = big.getContext('2d');
  const frames = [];
  for (const s of transcript) {
    const span = Math.max(0.2, s.end - s.start);
    const n = Math.min(6, Math.max(3, Math.round(span)));
    const cands = [];
    for (let k = 0; k < n; k++) {
      const t = Math.min(v.duration - 0.05, s.start + (span * (k + 0.5)) / n);
      await seek(v, t);
      sctx.drawImage(v, 0, 0, 96, 54);
      const g = gray(sctx.getImageData(0, 0, 96, 54).data);
      cands.push({ t, g, sharp: sharpness(g, 96, 54) });
    }
    let best = cands[0], bestScore = -Infinity;
    cands.forEach((c, i) => {
      const motion = (i > 0 ? diff(c.g, cands[i - 1].g) : 0) + (i < cands.length - 1 ? diff(c.g, cands[i + 1].g) : 0);
      const score = c.sharp - 2 * motion;
      if (score > bestScore) { bestScore = score; best = c; }
    });
    await seek(v, best.t);
    bctx.drawImage(v, 0, 0, W, H);
    frames.push({ index: s.index, time: +best.t.toFixed(2), dataUrl: big.toDataURL('image/jpeg', 0.82) });
    onProgress?.(frames.length, transcript.length);
  }
  URL.revokeObjectURL(v.src);
  return frames;
}
const gray = (d) => { const g = new Float32Array(d.length / 4); for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]; return g; };
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
function sharpness(g, w, h) {
  let s = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    s += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]);
  }
  return s / ((w - 2) * (h - 2));
}

// ------------------------------------------------------------------ audio for model_2

/** Spectrogram image + loudness features per sentence span (input to model_2). */
export function soundSegments(samples, transcript) {
  return transcript.map((s) => {
    const a = Math.floor(s.start * SR), b = Math.min(samples.length, Math.floor(Math.min(s.end, s.start + 15) * SR));
    const seg = samples.subarray(a, Math.max(a + 512, b));
    const { dataUrl, features } = spectrogram(seg);
    return { index: s.index, dataUrl, features };
  });
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
      re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi;
      re[i + k] += xr; im[i + k] += xi;
    }
  }
}

function spectrogram(seg) {
  const N = 512, hop = 256, bins = N / 2;
  const cols = Math.max(1, Math.floor((seg.length - N) / hop) + 1);
  const mags = [];
  let centroidSum = 0, hfSum = 0, totSum = 0, zc = 0, rmsList = [];
  for (let c = 0; c < cols; c++) {
    const re = new Float32Array(N), im = new Float32Array(N);
    let e = 0;
    for (let i = 0; i < N; i++) { const x = seg[c * hop + i] || 0; re[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))); e += x * x; }
    rmsList.push(Math.sqrt(e / N));
    fft(re, im);
    const col = new Float32Array(bins);
    let num = 0, den = 0, hf = 0;
    for (let k = 0; k < bins; k++) {
      const m = Math.hypot(re[k], im[k]); col[k] = m;
      num += k * m; den += m; if ((k * SR) / N > 4000) hf += m;
    }
    centroidSum += den ? (num / den) * (SR / N) : 0; hfSum += hf; totSum += den;
    mags.push(col);
  }
  for (let i = 1; i < seg.length; i++) if ((seg[i] >= 0) !== (seg[i - 1] >= 0)) zc++;
  const db = (x) => 20 * Math.log10(x + 1e-9);
  const rmsDb = rmsList.map(db);
  let onsets = 0;
  for (let i = 1; i < rmsDb.length; i++) if (rmsDb[i] - rmsDb[i - 1] > 6 && rmsDb[i] > -45) onsets++;
  const features = {
    seconds: +(seg.length / SR).toFixed(1),
    mean_loudness_db: +(rmsDb.reduce((a, b) => a + b, 0) / rmsDb.length).toFixed(1),
    peak_loudness_db: +Math.max(...rmsDb).toFixed(1),
    zero_crossing_rate: +(zc / seg.length).toFixed(3),
    spectral_centroid_hz: Math.round(centroidSum / cols),
    energy_above_4khz_ratio: +(totSum ? hfSum / totSum : 0).toFixed(3),
    transient_onsets_per_s: +(onsets / (seg.length / SR)).toFixed(2),
  };
  // draw: width ≤ 600 columns, 128 frequency rows (log-scaled magnitude)
  const Wd = Math.min(600, cols), Hd = 128;
  const canvas = Object.assign(document.createElement('canvas'), { width: Wd, height: Hd });
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(Wd, Hd);
  for (let x = 0; x < Wd; x++) {
    const col = mags[Math.floor((x * cols) / Wd)];
    for (let y = 0; y < Hd; y++) {
      const k = Math.floor(((Hd - 1 - y) * bins) / Hd);
      const v = Math.max(0, Math.min(1, (db(col[k]) + 60) / 70));
      const p = 4 * (y * Wd + x);
      img.data[p] = 255 * Math.min(1, v * 1.8); img.data[p + 1] = 255 * Math.max(0, v * 1.6 - 0.5); img.data[p + 2] = 255 * (v < 0.4 ? v * 1.5 : Math.max(0, 1 - v));
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), features };
}

function renderRecipe(r) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  $('#prep-result').innerHTML = `<h3>Recipe knowledge: ${esc(r.title)}</h3>
    <p>Ingredients: ${esc(r.ingredients.join(', ') || '—')}</p>
    <table class="recipe"><thead><tr><th>#</th><th>Time</th><th>Key frame</th><th>Transcript</th><th>Seen (model_1)</th><th>Heard (model_2)</th></tr></thead><tbody>
    ${r.steps.map((s) => `<tr><td>${s.index}</td><td>${s.start.toFixed(1)}–${s.end.toFixed(1)}s</td><td>${s.keyframe ? `<img src="${s.keyframe}" alt="Key frame ${s.index}: ${esc(s.visual)}">` : ''}</td><td>${esc(s.text)}</td><td>${esc(s.visual)}</td><td>${esc(s.sound)}</td></tr>`).join('')}
    </tbody></table>
    <details><summary>JSON</summary><pre>${esc(JSON.stringify(r, null, 2))}</pre></details>`;
}
