// model_2 translate (text → audio) and model_3 translate (audio → text).
// Claude cannot synthesize or recognize speech, so both use the browser's Web Speech models,
// each behind one function so the provider can be swapped.

/** model_2 translate: summary_1 / question_1 / reply_1 / closing_1 → spoken audio. Resolves when speech ends. */
export function speak(text: string, opts: { rate?: number; voiceName?: string } = {}): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = opts.rate ?? 0.95;
    const voice = window.speechSynthesis.getVoices().find((v) => v.name === opts.voiceName);
    if (voice) u.voice = voice;
    // some engines never fire onend; give up after a generous estimate of the speaking time
    const guard = setTimeout(resolve, 3000 + text.split(/\s+/).length * 600);
    u.onend = () => (clearTimeout(guard), resolve());
    u.onerror = () => (clearTimeout(guard), resolve());
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const recognitionAvailable = !!SR;

export interface Recording {
  /** user_speech_n (artifact audio) */
  audio: Blob | null;
  /** user_text_n (artifact language) — result of model_3 translate */
  transcript: string;
}

/**
 * human generate → user_speech: records the microphone with MediaRecorder while
 * model_3 (SpeechRecognition) transcribes the same speech. Call stop() to finish.
 */
export async function startRecording(onInterim?: (text: string) => void): Promise<{ stop: () => Promise<Recording> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start();

  let finalText = '';
  let interim = '';
  let recognition: any = null;
  let recognitionEnded: Promise<void> = Promise.resolve();
  if (SR) {
    recognition = new SR();
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (e: any) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    recognitionEnded = new Promise((res) => {
      recognition.onend = () => res();
      recognition.onerror = () => res();
    });
    recognition.start();
  }

  return {
    stop: async () => {
      const audioDone = new Promise<void>((res) => (recorder.onstop = () => res()));
      recorder.stop();
      recognition?.stop();
      await Promise.race([Promise.all([audioDone, recognitionEnded]), new Promise((r) => setTimeout(r, 2500))]);
      stream.getTracks().forEach((t) => t.stop());
      return {
        audio: chunks.length ? new Blob(chunks, { type: recorder.mimeType }) : null,
        transcript: (finalText + interim).trim(),
      };
    },
  };
}
