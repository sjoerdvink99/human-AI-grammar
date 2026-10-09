// Downloads the MediaPipe selfie segmentation model used by tool_1 extract (process 1).
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
const url = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const out = new URL('../client/public/models/selfie_segmenter.tflite', import.meta.url);
mkdirSync(new URL('../client/public/models/', import.meta.url), { recursive: true });
if (!existsSync(out)) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.statusText);
    writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    console.log('fetched selfie_segmenter.tflite');
  } catch (e) {
    console.warn('Could not download segmentation model; the app falls back to an oval mask.', e.message);
  }
}

// Serve MediaPipe's wasm runtime locally (no CDN at runtime).
import { cpSync } from 'node:fs';
const wasmSrc = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
if (existsSync(wasmSrc)) cpSync(wasmSrc, new URL('../client/public/mediapipe-wasm/', import.meta.url), { recursive: true });
