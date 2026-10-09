// Processes 6 & 7: human specify (slide_request) → model_3 generate~ (illustration) → tool_3 compose (slide).
import { useState } from "react";
import { composePerspectiveSlide, generateIllustration } from "../api.ts";
import { useApp, type Mode } from "../state.tsx";
import { Busy, ErrorBox } from "./Status.tsx";

export function MakeSlide({ mode, onDone }: { mode: Mode; onDone: () => void }) {
  const { state, dispatch } = useApp();
  const v = mode === "topdown" ? state.topdownPerspective : state.bottomupPerspective;
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!v) return null;

  async function run(withIllustration = true) {
    setError(null);
    try {
      let svg: string | undefined;
      if (withIllustration) {
        setStage("Generating an illustration…");
        svg = await generateIllustration(v!.current);
      }
      setStage("Composing the slide…");
      const slide = await composePerspectiveSlide(v!.current, svg);
      dispatch({ type: "addSlide", slide });
      setStage(null);
      onDone();
    } catch (e) {
      setStage(null);
      setError((e as Error).message);
    }
  }

  if (stage) return <Busy message={stage} />;
  return (
    <>
      {error && (
        <div>
          <ErrorBox error={error} onRetry={() => run(true)} />
          <button className="link" onClick={() => run(false)}>Compose without illustration</button>
        </div>
      )}
      <button className="accent" onClick={() => run(true)}>Confirm → make slide</button>
    </>
  );
}
