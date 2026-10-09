// r1 + r2 + r3 → [model_1 extract] → r4   (step 1)
import { useState } from "react";
import { runOp, uploadImage } from "../api";
import { ModelStep } from "../components/ModelStep";
import { RecordEditor, nextId } from "../components/RecordEditor";
import { clearFrom } from "../state";
import type { Element, Guideline } from "../../shared/schemas";
import type { StageProps } from "./types";

export function SetupStage({ s, set, goTo }: StageProps) {
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setUploadErr(null);
    try {
      const { imageId, imageUrl } = await uploadImage(f);
      set((x) => ({ ...clearFrom(x, 1), imageId, imageUrl }));
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section>
      <h2>Image, task and guidelines</h2>
      <div className="field">
        <label>Image <span className="rep">r1 · artifact visual</span></label>
        <div
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
        >
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => onFile(e.target.files?.[0])} />
          <span>{s.imageId ? "Image loaded — drop or choose another to replace" : "Drop an image here or choose a file (chart, figure, screenshot, photo)"}</span>
        </div>
        {uploadErr && <div className="error">⚠ {uploadErr}</div>}
      </div>
      <div className="field">
        <label>Task <span className="rep">r2 · instruction language</span></label>
        <textarea
          rows={3}
          placeholder="What are the descriptions for, and who reads them? e.g. Alt text for a news article chart, read by screen-reader users."
          value={s.task}
          onChange={(e) => set((x) => ({ ...x, task: e.target.value }))}
        />
      </div>
      <div className="field">
        <label>Guidelines <span className="rep">r3 · instruction record*</span></label>
        <RecordEditor<Guideline>
          rows={s.guidelines}
          columns={[
            { key: "id", label: "id", type: "readonly", width: "50px" },
            { key: "title", label: "Title", type: "text", width: "30%" },
            { key: "text", label: "Guideline", type: "textarea" },
          ]}
          onChange={(guidelines) => set((x) => ({ ...x, guidelines }))}
          newRow={() => ({ id: nextId(s.guidelines, "g"), title: "", text: "" })}
        />
      </div>
      <ModelStep
        label="Extract elements"
        op="[model_1 extract]"
        hasResult={s.elements.length > 0}
        disabled={!s.imageId || !s.task.trim()}
        disabledReason="Add an image and a task first."
        run={async () => {
          const guidelines = s.guidelines.filter((g) => g.title.trim());
          const elements = await runOp<Element>("extract-elements", { imageId: s.imageId, task: s.task, guidelines });
          set((x) => ({ ...clearFrom(x, 1), elements }));
          goTo(1);
        }}
      />
    </section>
  );
}
