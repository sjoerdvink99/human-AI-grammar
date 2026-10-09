import { useEffect, useRef, useState } from "react";

// [tool_2 translate]: spoken_goal_1 (audio) → goal_1 (language), via the browser speech recognizer.
type Rec = { start(): void; stop(): void; onresult: any; onerror: any; onend: any; interimResults: boolean; lang: string; continuous: boolean };
const SpeechRecognitionImpl: (new () => Rec) | undefined =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export function GoalInput({ goal, onGoal }: { goal: string; onGoal: (g: string) => void }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);

  useEffect(() => () => rec.current?.stop(), []);

  const toggle = () => {
    if (!SpeechRecognitionImpl) return;
    if (listening) { rec.current?.stop(); return; }
    setError(null);
    const r = new SpeechRecognitionImpl();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let finalText = "", partial = "";
      for (const res of e.results) (res.isFinal ? (finalText += res[0].transcript) : (partial += res[0].transcript));
      setInterim(partial);
      if (finalText) onGoal(finalText.trim());
    };
    r.onerror = (e: any) => setError(`Speech recognition: ${e.error}`);
    r.onend = () => { setListening(false); setInterim(""); };
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <div className="goal-input">
      <label htmlFor="goal">Goal</label>
      <div className="row">
        <input
          id="goal"
          value={listening && interim ? interim : goal}
          placeholder="What do you want to work on? e.g. “prepare the quarterly report”"
          onChange={(e) => onGoal(e.target.value)}
        />
        <button
          className={`mic ${listening ? "on" : ""}`}
          onClick={toggle}
          disabled={!SpeechRecognitionImpl}
          title={SpeechRecognitionImpl ? "Speak your goal" : "Speech recognition is not supported in this browser — type instead"}
        >
          {listening ? "■ Stop" : "🎤 Speak"}
        </button>
      </div>
      {listening && <div className="hint">Listening…</div>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
