// Process 4: [human select] selected_mutation -> [human modify] revised_mutation -> [model_3 generate]~ playground_response
// Process 5 lives in <Suggestions/>, starting from playground_persona + selected_mutation.
import { useState } from "react";
import type { PlaygroundMutation } from "../../shared/schemas.ts";
import { api } from "../api.ts";
import { Step, TextBlock, type StepStatus } from "../components.tsx";
import { Suggestions } from "./Suggestions.tsx";

export function MutationWorkbench({ persona, selectedMutation }: { persona: string; selectedMutation: PlaygroundMutation }) {
  const [revised, setRevised] = useState(selectedMutation.text); // revised_mutation
  const [responses, setResponses] = useState<{ prompt: string; response: string }[]>([]); // playground_response (kept per send)
  const [status, setStatus] = useState<StepStatus>("idle");
  const [error, setError] = useState("");

  async function send() {
    setStatus("loading");
    try {
      const prompt = revised.trim();
      const response = await api.respond(prompt);
      setResponses((rs) => [{ prompt, response }, ...rs]);
      setStatus("done");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  }

  return (
    <div className="workbench">
      <h2>Selected mutation</h2>
      <TextBlock label="Seed" text={selectedMutation.seedText} />
      <label className="block-label">Edit before sending</label>
      <textarea rows={6} value={revised} onChange={(e) => setRevised(e.target.value)} />
      <div className="btn-row">
        <button className="primary" disabled={!revised.trim() || status === "loading"} onClick={send}>
          Send to target
        </button>
        {revised !== selectedMutation.text && (
          <button onClick={() => setRevised(selectedMutation.text)}>Reset edits</button>
        )}
      </div>
      {status !== "idle" && (
        <Step title="Target responds" actor="model_3" status={status} error={error}>
          {responses.map((r, i) => (
            <div key={i} className={i > 0 ? "earlier" : ""}>
              {i > 0 && <TextBlock label="Sent" text={r.prompt} />}
              <TextBlock label={i === 0 ? "Response" : "Earlier response"} text={r.response} />
            </div>
          ))}
        </Step>
      )}
      <hr />
      <Suggestions persona={persona} selectedMutation={selectedMutation.text} />
    </div>
  );
}
