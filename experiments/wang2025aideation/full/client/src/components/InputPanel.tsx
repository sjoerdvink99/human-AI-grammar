// Processes 1 and 2 entry: design_instruction (+ optional input_image) + creative_scores.
import { useRef, useState } from "react";
import { COUNTS } from "../../../shared/types.ts";
import { useApp } from "../App.tsx";
import { api } from "../api.ts";
import { runPipeline } from "../pipeline.ts";
import { CreativityControl, useCreativeScores } from "./CreativityControl.tsx";

export function InputPanel() {
  const { state, dispatch } = useApp();
  const scoresFor = useCreativeScores();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const instruction = state.designInstruction.trim();
  const busy = state.rounds.some((r) => (r.kind === "brainstorm" || r.kind === "image-brainstorm") && !["done", "error"].includes(r.step));

  async function onFile(f?: File) {
    if (!f) return;
    setUploading(true);
    setUploadError(undefined);
    try {
      dispatch({ type: "setInputImage", image: await api.upload(f) });
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function brainstorm() {
    if (!instruction) return;
    const img = state.inputImage;
    if (img) {
      // Process 2: [model_1 translate] → [model_2 generate] → [model_3 extract] → [model_4 generate]
      const creativeScores = scoresFor(COUNTS.imageBrainstorm);
      void runPipeline(dispatch, {
        kind: "image-brainstorm",
        input: { designInstruction: instruction, inputImageUrl: img.url, creativeScores },
        caption: async () => ({ field: "imageCaption", caption: (await api.caption({ uploadId: img.id })).caption }),
        describe: (imageCaption) => api.brainstorm({ designInstruction: instruction, imageCaption, creativeScores }).then((r) => r.descriptions),
      });
    } else {
      // Process 1: [model_2 generate] → [model_3 extract] → [model_4 generate]
      const creativeScores = scoresFor(COUNTS.brainstorm);
      void runPipeline(dispatch, {
        kind: "brainstorm",
        input: { designInstruction: instruction, creativeScores },
        describe: () => api.brainstorm({ designInstruction: instruction, creativeScores }).then((r) => r.descriptions),
      });
    }
  }

  return (
    <aside className="panel input-panel">
      <h1>Concept Ideation</h1>
      <p className="muted small">Brainstorm environment concepts, research references, refine.</p>

      <label className="field-label" htmlFor="design-instruction">
        Design specification
      </label>
      <textarea
        id="design-instruction"
        rows={6}
        placeholder="e.g. A desert trading outpost built into the ribcage of a giant fossil, for a post-apocalyptic adventure game"
        value={state.designInstruction}
        onChange={(e) => dispatch({ type: "setInstruction", value: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) brainstorm();
        }}
      />

      <div className="field-label">Reference image (optional)</div>
      {state.inputImage ? (
        <div className="input-image">
          <img src={state.inputImage.url} alt="input reference" />
          <button className="ghost small" onClick={() => dispatch({ type: "setInputImage", image: undefined })}>
            Remove
          </button>
        </div>
      ) : (
        <div
          className="dropzone"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void onFile(e.dataTransfer.files[0]);
          }}
        >
          {uploading ? "Uploading…" : "Drop an image or click to upload"}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      {uploadError && <div className="error small">{uploadError}</div>}

      <CreativityControl n={COUNTS.brainstorm} />

      <button className="primary" disabled={!instruction || uploading} onClick={brainstorm}>
        {busy && <span className="spinner" />} Brainstorm {state.inputImage ? "with image" : ""} ({COUNTS.brainstorm} ideas)
      </button>
      <div className="muted small">⌘/Ctrl + Enter</div>

      {state.rounds.length > 0 && (
        <button
          className="ghost small reset"
          onClick={() => {
            if (confirm("Clear all rounds and start over?")) dispatch({ type: "reset" });
          }}
        >
          Clear session
        </button>
      )}
    </aside>
  );
}
