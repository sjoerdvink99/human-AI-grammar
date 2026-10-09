// Process 1: r1, r2, r3 inputs; [human specify] r4 (attribute spec) + r5 (extraction settings); triggers [model extract].
import { useEffect, useState } from "react";
import type { AttrType, AttributeSpec, ExtractionConfig, Project } from "../../../shared/types.ts";
import { api } from "../api.ts";

interface Props {
  project: Project;
  run: (fn: () => Promise<Project>) => Promise<void>;
  extracting: boolean;
  colors: Record<string, string>;
}

export default function SetupPanel({ project, run, extracting, colors }: Props) {
  const [vocabText, setVocabText] = useState(project.labels.vocabulary.join(", "));
  const [spec, setSpec] = useState<AttributeSpec>(project.attributeSpec);
  const [cfg, setCfg] = useState<ExtractionConfig>(project.extractionConfig);
  const [uploadLabel, setUploadLabel] = useState("");

  // Re-sync drafts when the project is replaced (demo / reset).
  useEffect(() => {
    setVocabText(project.labels.vocabulary.join(", "));
    setSpec(project.attributeSpec);
    setCfg(project.extractionConfig);
  }, [project.labels.vocabulary, project.attributeSpec, project.extractionConfig]);

  const vocab = vocabText
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const vocabDirty = vocab.join("|") !== project.labels.vocabulary.join("|");
  const st = project.extraction;
  const goldCount = Object.keys(project.labels.gold).length;

  const setAttr = (i: number, patch: Partial<AttributeSpec["attributes"][number]>) =>
    setSpec({ ...spec, attributes: spec.attributes.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  return (
    <section className="setup">
      <h2>1 · Data</h2>
      <div className="field">
        <label>Labels (comma-separated)</label>
        <div className="row">
          <input value={vocabText} onChange={(e) => setVocabText(e.target.value)} placeholder="e.g. cat, dog" />
          <button disabled={!vocabDirty} onClick={() => run(() => api.setLabels(vocab))}>
            Save
          </button>
        </div>
        <div className="chips">
          {project.labels.vocabulary.map((l) => (
            <span key={l} className="chip" style={{ background: colors[l] }}>
              {l}
            </span>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Known label for the next upload (optional)</label>
        <select value={uploadLabel} onChange={(e) => setUploadLabel(e.target.value)}>
          <option value="">— none —</option>
          {project.labels.vocabulary.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>
      <div className="row two">
        <label className="upload">
          + Dataset images ({project.images.length})
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            onChange={(e) => e.target.files && run(() => api.upload(e.target.files!, "dataset", uploadLabel || undefined))}
          />
        </label>
        <label className="upload">
          + Reference images ({project.references.length})
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            onChange={(e) => e.target.files && run(() => api.upload(e.target.files!, "reference", uploadLabel || undefined))}
          />
        </label>
      </div>
      <p className="hint">{goldCount} of {project.images.length} dataset images have a known label (used to measure rules).</p>
      {project.references.length > 0 && (
        <div className="refs">
          {project.references.map((r) => (
            <figure key={r.id} title={r.name}>
              <img src={`/images/${r.file}`} alt={r.name} />
              {r.label && <figcaption style={{ background: colors[r.label] }}>{r.label}</figcaption>}
              <button className="x" onClick={() => run(() => api.deleteImage(r.id))} aria-label="remove">
                ×
              </button>
            </figure>
          ))}
        </div>
      )}

      <h2>2 · What to extract</h2>
      <div className="field">
        <label>Goal</label>
        <textarea rows={2} value={spec.goal} onChange={(e) => setSpec({ ...spec, goal: e.target.value })} placeholder="What should the labels capture?" />
      </div>
      <label>Required attributes</label>
      {spec.attributes.map((a, i) => (
        <div key={i} className="attr-row">
          <input value={a.name} onChange={(e) => setAttr(i, { name: e.target.value })} placeholder="name" />
          <select value={a.type} onChange={(e) => setAttr(i, { type: e.target.value as AttrType })}>
            <option value="categorical">categorical</option>
            <option value="boolean">boolean</option>
            <option value="number">number</option>
          </select>
          {a.type === "categorical" && (
            <input
              value={(a.values ?? []).join(", ")}
              onChange={(e) => setAttr(i, { values: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
              placeholder="values (blank: model proposes)"
            />
          )}
          <button className="x" onClick={() => setSpec({ ...spec, attributes: spec.attributes.filter((_, j) => j !== i) })}>
            ×
          </button>
        </div>
      ))}
      <button onClick={() => setSpec({ ...spec, attributes: [...spec.attributes, { name: "", type: "categorical", values: [] }] })}>
        + attribute
      </button>

      <h2>3 · Extraction settings</h2>
      <div className="grid2">
        <label>
          Max attributes
          <input type="number" min={1} max={20} value={cfg.maxAttributes} onChange={(e) => setCfg({ ...cfg, maxAttributes: Number(e.target.value) })} />
        </label>
        <label>
          Images per model call
          <input type="number" min={1} max={12} value={cfg.batchSize} onChange={(e) => setCfg({ ...cfg, batchSize: Number(e.target.value) })} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={cfg.allowNewAttributes} onChange={(e) => setCfg({ ...cfg, allowNewAttributes: e.target.checked })} />
        Let the model propose further attributes
      </label>
      <div className="field">
        <label>Notes for the model</label>
        <textarea rows={2} value={cfg.notes} onChange={(e) => setCfg({ ...cfg, notes: e.target.value })} placeholder="e.g. ignore the background" />
      </div>
      <button
        className="primary"
        disabled={extracting || !project.images.length || project.labels.vocabulary.length < 2 || vocabDirty}
        onClick={() => {
          if (project.rounds.length && !confirm("Re-extracting discards labels and rounds. Continue?")) return;
          const cleaned = { ...spec, attributes: spec.attributes.filter((a) => a.name.trim()) };
          run(() => api.extract(cleaned, cfg));
        }}
      >
        {extracting ? "Extracting…" : project.records.length ? "Re-extract attributes" : "Extract attributes"}
      </button>
      {st.phase !== "idle" && (
        <div className={`status ${st.phase}`}>
          {st.phase === "schema" && "Model is defining the attribute schema…"}
          {st.phase === "records" && `Model is describing images: ${st.done}/${st.total}`}
          {st.phase === "done" && `Extracted ${project.schema.length} attributes for ${project.records.length} images.`}
          {st.phase === "error" && `Extraction failed: ${st.message}`}
          {(st.phase === "schema" || st.phase === "records") && (
            <progress max={st.total} value={st.phase === "schema" ? undefined : st.done} />
          )}
        </div>
      )}
    </section>
  );
}
