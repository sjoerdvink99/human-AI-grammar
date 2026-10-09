// human specify (spoken_requirements, audio) → tool_2 translate (requirements, language)
import { useRef, useState } from "react";
import type { SpokenRequirements } from "../domain/types";
import { speechToTextAvailable, startRecording, type Recording } from "../tools/speech";

interface Props {
  spoken: SpokenRequirements | null;
  requirements: string;
  onSpoken(s: SpokenRequirements): void;
  onRequirements(text: string): void;
  disabled: boolean;
}

export function RequirementsPanel({ spoken, requirements, onSpoken, onRequirements, disabled }: Props) {
  const recRef = useRef<Recording | null>(null);
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const baseRef = useRef("");

  const start = async () => {
    setError(null);
    baseRef.current = requirements.trim();
    try {
      recRef.current = await startRecording({
        onText: (finalText, interimText) => {
          onRequirements([baseRef.current, finalText].filter(Boolean).join(" "));
          setInterim(interimText);
        },
        onError: setError,
      });
      setRecording(true);
    } catch (e) {
      setError(`Microphone unavailable: ${e instanceof Error ? e.message : e}. Type the requirements instead.`);
    }
  };

  const stop = async () => {
    const r = recRef.current;
    recRef.current = null;
    setRecording(false);
    setInterim("");
    if (!r) return;
    const { blob, durationMs } = await r.stop();
    if (spoken) URL.revokeObjectURL(spoken.audioUrl);
    onSpoken({ audioUrl: URL.createObjectURL(blob), mimeType: blob.type, durationMs });
  };

  return (
    <div className="panel-body">
      <div className="row">
        {!recording ? (
          <button className="primary" onClick={start} disabled={disabled}>🎙 Speak requirements</button>
        ) : (
          <button className="danger" onClick={stop}>■ Stop recording</button>
        )}
        {recording && <span className="rec-dot">recording…</span>}
        {!speechToTextAvailable() && <span className="small muted">No speech-to-text in this browser — typing works too.</span>}
      </div>
      {spoken && !recording && (
        <div className="row small">
          <span className="muted">spoken_requirements ({(spoken.durationMs / 1000).toFixed(1)} s):</span>
          <audio controls src={spoken.audioUrl} />
        </div>
      )}
      <label className="field-label">Transcript (requirements) — editable</label>
      <textarea
        rows={4}
        value={requirements + (interim ? ` ${interim}` : "")}
        placeholder="e.g. A calm neighbourhood park. The buildings should be low timber houses. Put benches and a café on the square. The pond needs a wooden boardwalk."
        onChange={(e) => onRequirements(e.target.value)}
        disabled={recording || disabled}
      />
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
