// Process 4: (r14 + r15) → [human specify] → r20 → [model_3 generate]~ → (r21)*
import { useState } from "react";
import { api } from "../api";
import { CopyButton, Step, useStep } from "./ui";

export function CopyPanel({ image, caption }: { image: string; caption: string }) {
  const [request, setRequest] = useState(""); // r20
  const [texts, setTexts] = useState<string[]>([]); // r21*
  const s = useStep(api.model3GenerateCopy);
  const go = () => s.run({ image, caption, request }).then(setTexts).catch(() => {});
  return (
    <>
      <Step op="[human specify]" title="What text do you need?" produces="r20">
        <textarea rows={2} value={request} placeholder="e.g. three Instagram captions, playful, with one call to action and up to 2 hashtags"
          onChange={(e) => setRequest(e.target.value)} />
        <button className="primary" disabled={!request.trim() || s.status === "running"} onClick={go}>Write copy</button>
      </Step>
      {s.status !== "idle" && (
        <Step op="[model_3 generate]" generative title="Copy options" produces="r21*" status={s.status} error={s.error} onRetry={go}>
          <ol className="ideas">
            {texts.map((t, i) => (
              <li key={i}><span className="pre">{t}</span><CopyButton text={t} /></li>
            ))}
          </ol>
        </Step>
      )}
    </>
  );
}
