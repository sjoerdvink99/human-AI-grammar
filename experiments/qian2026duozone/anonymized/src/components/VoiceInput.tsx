// Process 1: (r1: instruction audio) -> [tool_2 translate] -> (r2: instruction language)
// tool_2 is the browser's speech recogniser (Web Speech API). The text field stays editable.
import { useEffect, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
const Recognition: any =
  typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

export function VoiceInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<any>(null);
  const base = useRef("");

  useEffect(() => () => rec.current?.abort?.(), []);

  const start = () => {
    if (!Recognition) return;
    setError(null);
    const r = new Recognition();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = true;
    base.current = value ? value.trim() + " " : "";
    let finalText = "";
    r.onresult = (e: any) => {
      let tmp = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t;
        else tmp += t;
      }
      setInterim(tmp);
      onChange((base.current + finalText).trim());
    };
    r.onerror = (e: any) => setError(`Speech recognition: ${e.error}`);
    r.onend = () => {
      setListening(false);
      setInterim("");
    };
    rec.current = r;
    r.start();
    setListening(true);
  };

  const stop = () => rec.current?.stop();

  return (
    <div className="voice">
      <div className="voice-row">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Describe the room, e.g. “A calm reading corner by the window with a sofa for guests and room for a desk.”"
          rows={3}
        />
        <button
          type="button"
          className={`mic ${listening ? "on" : ""}`}
          onClick={listening ? stop : start}
          disabled={!Recognition}
          title={Recognition ? (listening ? "Stop recording" : "Speak your request") : "Speech recognition is not supported in this browser"}
        >
          {listening ? "■ Stop" : "🎙 Speak"}
        </button>
      </div>
      {listening && <div className="interim">Listening… {interim}</div>}
      {!Recognition && <div className="muted small">Voice input needs a browser with the Web Speech API (Chrome, Edge, Safari). You can type instead.</div>}
      {error && <div className="error small">{error}</div>}
    </div>
  );
}
