// model_1 translate: audio -> language. The browser's speech recognizer transcribes while
// MediaRecorder keeps the audio itself (the instruction audio representation).
// Swap transcription here (e.g. upload `audio` to a Whisper endpoint) without touching the UI.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Recognition = any;

export interface CaptureResult { transcript: string; audio: Blob | null }
export interface Capture { stop(): Promise<CaptureResult> }

const RecognitionCtor: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;
export const recognitionSupported = !!RecognitionCtor;

export async function startCapture(onInterim: (text: string) => void): Promise<Capture> {
  // Audio capture
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start();
  } catch {
    recorder = null;
  }

  // Transcription
  let finalText = '';
  let interim = '';
  let rec: Recognition | null = null;
  let ended: Promise<void> = Promise.resolve();
  if (RecognitionCtor) {
    rec = new RecognitionCtor();
    rec.lang = navigator.language || 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t + ' ';
        else interim += t;
      }
      onInterim((finalText + interim).trim());
    };
    ended = new Promise<void>((res) => { rec.onend = () => res(); rec.onerror = () => res(); });
    rec.start();
  }

  return {
    async stop() {
      const audioDone = new Promise<Blob | null>((res) => {
        if (!recorder || recorder.state === 'inactive') return res(null);
        recorder.onstop = () => res(new Blob(chunks, { type: recorder!.mimeType }));
        recorder.stop();
      });
      if (rec) rec.stop();
      const timeout = new Promise<void>((r) => setTimeout(r, 2500));
      await Promise.race([ended, timeout]);
      const audio = await audioDone;
      stream?.getTracks().forEach((t) => t.stop());
      return { transcript: (finalText + interim).trim(), audio };
    },
  };
}
