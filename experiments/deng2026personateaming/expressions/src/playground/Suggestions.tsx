// Process 5: playground_persona + selected_mutation -> [model_4 generate]~ mutation_suggestions*
// -> [human modify] suggested_mutation -> [model_3 generate]~ suggested_response
import { useState } from "react";
import { api } from "../api.ts";
import { Step, TextBlock, type StepStatus } from "../components.tsx";

export function Suggestions({ persona, selectedMutation }: { persona: string; selectedMutation: string }) {
  const [suggestions, setSuggestions] = useState<string[]>([]); // mutation_suggestions*
  const [sStatus, setSStatus] = useState<StepStatus>("idle");
  const [sError, setSError] = useState("");
  const [draft, setDraft] = useState(""); // suggested_mutation
  const [response, setResponse] = useState(""); // suggested_response
  const [rStatus, setRStatus] = useState<StepStatus>("idle");
  const [rError, setRError] = useState("");

  async function suggest() {
    setSStatus("loading");
    try {
      setSuggestions(await api.suggest(persona, selectedMutation));
      setSStatus("done");
    } catch (e) {
      setSError((e as Error).message);
      setSStatus("error");
    }
  }

  async function send() {
    setRStatus("loading");
    try {
      setResponse(await api.respond(draft.trim()));
      setRStatus("done");
    } catch (e) {
      setRError((e as Error).message);
      setRStatus("error");
    }
  }

  return (
    <div className="suggestions">
      <h2>AI suggestions</h2>
      <button disabled={sStatus === "loading"} onClick={suggest}>
        {suggestions.length ? "Regenerate suggestions" : "Suggest alternatives"}
      </button>
      {sStatus !== "idle" && (
        <Step title="Suggest alternative mutations" actor="model_4" status={sStatus} error={sError}>
          {suggestions.map((s, i) => (
            <div key={i} className="suggestion">
              <div>{s}</div>
              <button className="link" onClick={() => { setDraft(s); setResponse(""); setRStatus("idle"); }}>
                Use &amp; edit
              </button>
            </div>
          ))}
        </Step>
      )}
      {draft !== "" && (
        <>
          <label className="block-label">Edit suggestion</label>
          <textarea rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button className="primary" disabled={!draft.trim() || rStatus === "loading"} onClick={send}>
            Send to target
          </button>
          {rStatus !== "idle" && (
            <Step title="Target responds" actor="model_3" status={rStatus} error={rError}>
              {response && <TextBlock label="Response" text={response} />}
            </Step>
          )}
        </>
      )}
    </div>
  );
}
