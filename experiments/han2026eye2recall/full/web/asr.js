// [human generate] user_speech (MediaRecorder) + [model_3 translate] user_text.
//
// model_3 default provider: the browser's Web Speech API (SpeechRecognition). In Chrome this
// sends audio to the browser vendor's speech service. Swap by replacing `transcriber()`.
// When no recognizer exists, the UI falls back to a typed answer.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const asrAvailable = !!SR;

function transcriber(lang, onPartial) {
  const rec = new SR();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = "";
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interim += r[0].transcript;
    }
    onPartial((finalText + interim).trim());
  };
  return { rec, text: () => finalText.trim() };
}

// Starts listening. Returns { stop(): Promise<{text, audio: Blob|null}> }.
// Auto-stops after `silenceMs` without new speech once something has been said.
export async function listen({ lang = "en-US", onPartial = () => {}, onAutoStop = () => {}, silenceMs = 4000 } = {}) {
  let stream = null, recorder = null, chunks = [];
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start();
  } catch { /* no mic: transcript-only */ }

  let latest = "", silenceTimer = null, asr = null, stopped = false;
  if (SR) {
    asr = transcriber(lang, (t) => {
      latest = t;
      onPartial(t);
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => onAutoStop(), silenceMs);
    });
    asr.rec.onend = () => { if (!stopped) try { asr.rec.start(); } catch {} }; // keep alive
    asr.rec.start();
  }

  return {
    stop: () => new Promise((resolve) => {
      stopped = true;
      clearTimeout(silenceTimer);
      if (asr) try { asr.rec.stop(); } catch {}
      const finish = () => {
        stream && stream.getTracks().forEach((t) => t.stop());
        const audio = chunks.length ? new Blob(chunks, { type: recorder.mimeType || "audio/webm" }) : null;
        // give the recognizer a moment to deliver its last final result
        setTimeout(() => resolve({ text: (asr ? asr.text() : "") || latest, audio }), 400);
      };
      if (recorder && recorder.state !== "inactive") { recorder.onstop = finish; recorder.stop(); }
      else finish();
    }),
  };
}
