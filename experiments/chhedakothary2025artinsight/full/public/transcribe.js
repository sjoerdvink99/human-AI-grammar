// [tool translate]: audio_recording_1 -> transcript_1, using the platform speech recognition
// framework (Web Speech API). It listens to the same microphone input while it is recorded.
// To swap in another recognizer (e.g. server-side Whisper), keep this module's interface:
//   startTranscription({ lang, onUpdate }) -> { stop(): Promise<string> }
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function transcriptionSupported() {
  return !!Recognition;
}

export function startTranscription({ lang = navigator.language || 'en-US', onUpdate = () => {} } = {}) {
  if (!Recognition) return { stop: async () => '' };
  const finals = [];
  let interim = '';
  let active = true;
  let rec;

  const emit = () => onUpdate([...finals, interim].filter(Boolean).join(' '));

  const begin = () => {
    rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals.push(r[0].transcript.trim());
        else interim += r[0].transcript;
      }
      emit();
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') active = false; };
    // Recognizers stop after silence; restart while the recording continues.
    rec.onend = () => {
      if (active) { try { begin(); } catch { /* ignore */ } }
      else if (resolveStop) resolveStop();
    };
    rec.start();
  };

  let resolveStop = null;
  begin();

  return {
    stop: () => new Promise((resolve) => {
      active = false;
      const finish = () => {
        if (interim.trim()) finals.push(interim.trim());
        interim = '';
        resolve(finals.join(' ').replace(/\s+/g, ' ').trim());
      };
      resolveStop = finish;
      try { rec.stop(); } catch { finish(); }
      setTimeout(finish, 2500); // safety net if onend never fires
    }),
  };
}
