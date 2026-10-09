// Browser media helpers: camera frames (r1, r16), microphone recording (r2),
// and the speech-recognition tool used by [tool_1 translate] (r2 -> r6).

export function frameFromVideo(video: HTMLVideoElement, maxSide = 1024): string {
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

export function frameFromFile(file: File, maxSide = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export type Recording = { url: string; blob: Blob; durationMs: number; recognized: string };

type SR = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  start(): void;
  stop(): void;
};

export function speechRecognitionAvailable(): boolean {
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

/**
 * Records the microphone. While recording, the browser speech recogniser runs
 * on the same stream; its text is held back until [tool_1 translate] commits it.
 */
export async function startRecording(onInterim: (text: string) => void): Promise<() => Promise<Recording>> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const started = Date.now();
  rec.start();

  let finalText = '';
  let interim = '';
  let recognizer: SR | null = null;
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (Ctor) {
    recognizer = new Ctor() as SR;
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.lang = navigator.language || 'en-US';
    recognizer.onresult = (e: any) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      onInterim((finalText + interim).trim());
    };
    recognizer.onerror = () => {};
    try {
      recognizer.start();
    } catch {
      recognizer = null;
    }
  }

  return () =>
    new Promise<Recording>((resolve) => {
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        // Give the recogniser a moment to deliver its last final result.
        setTimeout(() => {
          resolve({
            url: URL.createObjectURL(blob),
            blob,
            durationMs: Date.now() - started,
            recognized: (finalText + interim).trim(),
          });
        }, 400);
      };
      recognizer?.stop();
      rec.stop();
    });
}

/** Browser fallback for [model_4 translate] when the server has no TTS. */
export function speakInBrowser(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
