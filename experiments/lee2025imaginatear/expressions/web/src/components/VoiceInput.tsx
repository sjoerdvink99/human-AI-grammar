// Audio instruction input (brainstorm_audio, creation_audio, edit_audio, removal_audio …).
// Push-to-talk → model_5 transcript; a typed request is accepted as a fallback.
import { useRef, useState } from "react";
import { speechAvailable, startTranscription } from "../model5_transcribe";

export function VoiceInput(props: { placeholder: string; busy?: boolean; onSubmit: (text: string, spoken: boolean) => void; submitLabel?: string }) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const canSpeak = speechAvailable();

  const toggleMic = () => {
    if (listening) {
      stopRef.current();
      return;
    }
    setErr(null);
    setListening(true);
    stopRef.current = startTranscription({
      onPartial: (t) => setText(t),
      onFinal: (t) => {
        setListening(false);
        if (t) {
          props.onSubmit(t, true); // spoken requests are sent as soon as speech ends
          setText("");
        }
      },
      onError: (e) => {
        setErr(e);
        setListening(false);
      },
    });
  };

  const submit = () => {
    const t = text.trim();
    if (!t || props.busy) return;
    props.onSubmit(t, false);
    setText("");
  };

  return (
    <div className="voice">
      <button className={`mic ${listening ? "on" : ""}`} onClick={toggleMic} disabled={!canSpeak || props.busy} title={canSpeak ? "Push to talk (model_5 speech → text)" : "Speech recognition unavailable in this browser"}>
        {listening ? "■" : "🎤"}
      </button>
      <input value={text} placeholder={props.placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} disabled={props.busy} />
      <button onClick={submit} disabled={props.busy || !text.trim()}>{props.busy ? "…" : props.submitLabel ?? "Send"}</button>
      {err && <div className="err small">{err}</div>}
    </div>
  );
}
