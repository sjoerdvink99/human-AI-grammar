// human generate (-> r15 audio) and model_3 translate (r15 -> r16 text).
// The learner's speech is recorded with MediaRecorder (kept as the audio artifact) while the browser's
// speech-recognition model transcribes it. transcribe() is the swappable model_3 seam.
import { useCallback, useRef, useState } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecognition = any;

function getRecognitionCtor(): (new () => AnyRecognition) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => AnyRecognition) | null;
}

export const speechRecognitionAvailable = () => getRecognitionCtor() !== null;

export interface VoiceAnswer {
  audioUrl: string | null;
  transcript: string;
}

export function useVoiceAnswer() {
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recog = useRef<AnyRecognition>(null);
  const finalText = useRef("");
  const latest = useRef("");
  const stream = useRef<MediaStream | null>(null);

  const start = useCallback(async () => {
    setError(null);
    setInterim("");
    finalText.current = "";
    latest.current = "";
    chunks.current = [];
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream.current);
      mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.start();
      recorder.current = mr;
    } catch {
      setError("Microphone unavailable: type your answer instead.");
      recorder.current = null;
    }
    const Ctor = getRecognitionCtor();
    if (Ctor) {
      const r = new Ctor();
      r.continuous = true;
      r.interimResults = true;
      r.lang = navigator.language || "en-US";
      r.onresult = (ev: AnyRecognition) => {
        let interimText = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) finalText.current += res[0].transcript + " ";
          else interimText += res[0].transcript;
        }
        latest.current = (finalText.current + interimText).trim();
        setInterim(latest.current);
      };
      r.onerror = (ev: AnyRecognition) => {
        if (ev.error !== "no-speech" && ev.error !== "aborted") setError(`Speech recognition: ${ev.error}. You can type or edit the transcript.`);
      };
      try {
        r.start();
        recog.current = r;
      } catch {
        recog.current = null;
      }
    } else {
      setError("This browser has no speech recognition: type or edit the transcript after recording.");
    }
    setRecording(true);
  }, []);

  const stop = useCallback(async (): Promise<VoiceAnswer> => {
    setRecording(false);
    const transcriptDone = new Promise<void>((resolve) => {
      const r = recog.current;
      if (!r) return resolve();
      r.onend = () => resolve();
      try {
        r.stop();
      } catch {
        resolve();
      }
      setTimeout(resolve, 1500);
    });
    const audioDone = new Promise<string | null>((resolve) => {
      const mr = recorder.current;
      if (!mr || mr.state === "inactive") return resolve(null);
      mr.onstop = () => resolve(URL.createObjectURL(new Blob(chunks.current, { type: mr.mimeType })));
      mr.stop();
    });
    const [audioUrl] = await Promise.all([audioDone, transcriptDone]);
    stream.current?.getTracks().forEach((t) => t.stop());
    const transcript = finalText.current.trim() || latest.current;
    return { audioUrl, transcript };
  }, []);

  return { recording, interim, error, start, stop };
}
