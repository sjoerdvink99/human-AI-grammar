// Push-to-talk microphone buttons with a typed fallback.
import { useState } from "react";
import type { Figurine, Utterance } from "../../shared/types.ts";
import { startUtterance, stopUtterance, transcriptionAvailable, typedUtterance } from "../tools/speech.ts";

interface Props {
  speakers: Figurine[];
  disabled?: boolean;
  now: () => number;
  onUtterance: (u: Utterance) => void;
}

export function SpeakControls({ speakers, disabled, now, onUtterance }: Props) {
  const [talking, setTalking] = useState<Figurine | null>(null);
  const [typed, setTyped] = useState("");
  const [typedSpeaker, setTypedSpeaker] = useState<Figurine>(speakers[0]);

  const down = async (who: Figurine) => {
    if (disabled || talking) return;
    setTalking(who);
    await startUtterance(who, now());
  };
  const up = async () => {
    if (!talking) return;
    setTalking(null);
    const u = await stopUtterance();
    if (u) onUtterance(u);
  };
  const submitTyped = () => {
    if (!typed.trim() || disabled) return;
    onUtterance(typedUtterance(typedSpeaker, now(), typed.trim()));
    setTyped("");
  };

  return (
    <div className="speak">
      <div className="speak-row">
        {speakers.map((who) => (
          <button
            key={who}
            className={`talk ${who} ${talking === who ? "on" : ""}`}
            disabled={disabled}
            onPointerDown={() => down(who)}
            onPointerUp={up}
            onPointerLeave={up}
          >
            🎙 {talking === who ? "Listening… release to finish" : `Hold to speak as ${who}`}
          </button>
        ))}
      </div>
      {!transcriptionAvailable && <div className="hint warn">This browser has no speech transcription service — type lines below (Chrome/Edge/Safari support voice).</div>}
      <div className="speak-row">
        {speakers.length > 1 && (
          <select value={typedSpeaker} onChange={(e) => setTypedSpeaker(e.target.value as Figurine)} disabled={disabled}>
            {speakers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <input
          className="grow"
          placeholder={`…or type what the ${speakers.length > 1 ? typedSpeaker : speakers[0]} says and press Enter`}
          value={typed}
          disabled={disabled}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submitTyped()}
        />
        <button onClick={submitTyped} disabled={disabled || !typed.trim()}>Say</button>
      </div>
    </div>
  );
}
