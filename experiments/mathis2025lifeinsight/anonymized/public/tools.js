// Deterministic client-side tools.

/**
 * [tool_1 translate] : (r3_1 instruction audio) -> (r4_1 instruction language)
 * Speech-to-text with the browser Web Speech API. It listens to the same microphone stream
 * while r3_1 is being recorded, so start() is called with recording and stop() resolves the transcript.
 * Swap this object for a server STT (e.g. Whisper) by POSTing r3_1 instead.
 */
export function createTool1Translate({ lang = 'en-US', onInterim } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  let rec, finalText = '', interim = '', done;
  return {
    start() {
      finalText = ''; interim = '';
      rec = new SR();
      rec.lang = lang; rec.continuous = true; rec.interimResults = true;
      done = new Promise(resolve => { rec.onend = () => resolve(); });
      rec.onresult = e => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript + ' ';
          else interim += r[0].transcript;
        }
        onInterim && onInterim((finalText + interim).trim());
      };
      rec.onerror = () => {};
      rec.start();
    },
    async stop() {
      if (!rec) return '';
      try { rec.stop(); } catch {}
      await Promise.race([done, new Promise(r => setTimeout(r, 2500))]);
      return (finalText + interim).trim();
    },
  };
}

/**
 * [tool_2 modify] : (r1_1 artifact visual) -> (r1_2 artifact visual)
 * Applies EXIF orientation, downscales so the long side is at most maxSide, re-encodes as JPEG.
 */
export async function tool2Modify(r1_1Blob, { maxSide = 1024, quality = 0.85 } = {}) {
  const bmp = await createImageBitmap(r1_1Blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), width: w, height: h, original: { width: bmp.width, height: bmp.height } };
}
