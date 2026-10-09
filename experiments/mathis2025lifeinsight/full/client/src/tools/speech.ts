// [human specify] records spoken_question_1 (audio); [tool_1 translate] transcribes it to question_1.
// Speech recognition library: the browser Web Speech API. The raw audio is recorded in parallel
// with MediaRecorder so the spoken question is kept as audio as well.

type SR = {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null;
};

function getRecognitionCtor(): (new () => SR) | null {
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechRecognitionSupported = () => getRecognitionCtor() !== null;

export interface ListenSession {
  /** Second button press: stop listening now. */
  stop(): void;
  /** Resolves when the wearer stops speaking (or stop() is called). */
  done: Promise<{ spokenQuestion: Blob | null; question: string }>;
}

export function listen(lang = navigator.language || "en-US", maxMs = 15_000): ListenSession {
  const Ctor = getRecognitionCtor();
  if (!Ctor) throw new Error("Speech recognition is not supported in this browser");

  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.continuous = false;   // ends automatically after a pause in speech
  recognition.interimResults = false;

  let finished = false;
  let recorder: MediaRecorder | null = null;
  let micStream: MediaStream | null = null;
  const chunks: Blob[] = [];
  const audioDone = new Promise<Blob | null>((resolve) => {
    navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => {
      micStream = s;
      recorder = new MediaRecorder(s);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        s.getTracks().forEach((t) => t.stop());
        resolve(chunks.length ? new Blob(chunks, { type: recorder!.mimeType }) : null);
      };
      recorder.start();
      if (finished) recorder.stop();
    }).catch(() => resolve(null));
  });

  let transcript = "";
  const textDone = new Promise<string>((resolve, reject) => {
    recognition.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) transcript += e.results[i][0].transcript;
      }
    };
    recognition.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // handled as empty transcript
      reject(new Error(`Speech recognition error: ${e.error}`));
    };
    recognition.onend = () => resolve(transcript.trim());
  });
  const finish = () => {
    if (finished) return;
    finished = true;
    try { recognition.stop(); } catch { /* already stopped */ }
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else if (!recorder && micStream) (micStream as MediaStream).getTracks().forEach((t) => t.stop());
  };
  const timer = setTimeout(finish, maxMs);
  recognition.start();

  const done = textDone
    .finally(() => { clearTimeout(timer); finish(); })
    .then(async (question) => ({ question, spokenQuestion: await audioDone }));
  return { stop: finish, done };
}
