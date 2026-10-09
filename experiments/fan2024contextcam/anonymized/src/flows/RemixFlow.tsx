// Process 5: (r22 image + r23 instruction) → [tool_1 extract] → [model_8 translate]~ → [model_1 assign] → [model_1 select]
// → [model_2 generate]~ → r25* → [human select] → r26 → edit chain → r30
import { useState } from "react";
import { api } from "../api";
import { wrapRaster } from "../../shared/svg";
import type { TermRecord, TermScores, TermSelection } from "../../shared/types";
import { IdeaList, Prose, SelectionNote, Step, SvgView, TermTable, useStep } from "../components/ui";
import { EditPipeline, type EditTrace } from "../components/EditPipeline";

async function fileToVisual(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  if (file.type === "image/svg+xml") return await file.text();
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  // Downscale large rasters so the model prompt and payload stay small.
  const max = 1024;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k);
  const h = Math.round(img.naturalHeight * k);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(img, 0, 0, w, h);
  return wrapRaster(c.toDataURL("image/jpeg", 0.88), w, h);
}

export function RemixFlow() {
  const [image, setImage] = useState<string>(); // r22
  const [instruction, setInstruction] = useState(""); // r23
  const [record, setRecord] = useState<TermRecord>(); // r2_2
  const [description, setDescription] = useState(""); // r24
  const [scores, setScores] = useState<TermScores>(); // r3_2 + r4_2
  const [selection, setSelection] = useState<TermSelection>(); // r5_2
  const [ideas, setIdeas] = useState<string[]>([]); // r25*
  const [picked, setPicked] = useState<string | null>(null); // r26
  const [run, setRun] = useState(0);
  const [result, setResult] = useState<{ svg: string; trace: EditTrace }>(); // r30

  const sExtract = useStep(api.tool1Extract);
  const sDescribe = useStep(api.model8Describe);
  const sAssign = useStep(api.model1Assign);
  const sSelect = useStep(api.model1SelectOne);
  const sGenerate = useStep(api.model2GenerateEditIdeas);

  const resetFromIdeas = () => { setPicked(null); setResult(undefined); };

  const start = async () => {
    if (!image) return;
    setRecord(undefined); setDescription(""); setScores(undefined); setSelection(undefined); setIdeas([]); resetFromIdeas();
    [sDescribe, sAssign, sSelect, sGenerate].forEach((s) => s.reset());
    try {
      const r2 = await sExtract.run(instruction);
      setRecord(r2);
      await fromDescribe(image, r2);
    } catch { /* shown */ }
  };
  const fromDescribe = async (img: string, r2: TermRecord) => {
    const d = await sDescribe.run(img);
    setDescription(d);
    await fromAssign(img, r2, d);
  };
  const fromAssign = async (img: string, r2: TermRecord, d: string) => {
    const s = await sAssign.run({ instruction, record: r2, imageDescription: d });
    setScores(s);
    await fromSelect(img, r2, d, s);
  };
  // State before this step is r22 + r24 + r3_2 + r4_2 + r2_2 (no r23), so the instruction is not sent.
  const fromSelect = async (img: string, r2: TermRecord, d: string, s: TermScores) => {
    const sel = await sSelect.run({ record: r2, scores: s, imageDescription: d });
    setSelection(sel);
    await fromGenerate(img, d, sel);
  };
  const fromGenerate = async (img: string, d: string, sel: TermSelection) => {
    resetFromIdeas();
    setIdeas(await sGenerate.run({ image: img, imageDescription: d, selection: sel }));
  };

  const busy = [sExtract, sDescribe, sAssign, sSelect, sGenerate].some((s) => s.status === "running");

  return (
    <div className="flow two-col">
      <div className="col">
        <h2>5 · Remix an image</h2>
        <Step op="(r22 + r23)" title="Image and instruction">
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImage(await fileToVisual(f)); }} />
          <textarea rows={3} value={instruction} placeholder="e.g. turn this street photo into a poster about cycling to work"
            onChange={(e) => setInstruction(e.target.value)} />
          <button className="primary" disabled={!image || !instruction.trim() || busy} onClick={start}>Suggest edits</button>
        </Step>
        {sExtract.status !== "idle" && <Step op="[tool_1 extract]" title="Candidate terms" produces="r2_2" status={sExtract.status} error={sExtract.error} />}
        {sDescribe.status !== "idle" && (
          <Step op="[model_8 translate]" generative title="Image description" produces="r24" status={sDescribe.status} error={sDescribe.error}
            onRetry={image && record ? () => fromDescribe(image, record).catch(() => {}) : undefined}>
            {description && <Prose text={description} />}
          </Step>
        )}
        {sAssign.status !== "idle" && record && (
          <Step op="[model_1 assign]" title="Score terms" produces="r3_2 + r4_2" status={sAssign.status} error={sAssign.error}
            onRetry={image ? () => fromAssign(image, record, description).catch(() => {}) : undefined}>
            <TermTable record={record} scores={scores} selections={selection ? [{ name: "r5_2", sel: selection, cls: "subj" }] : []} />
          </Step>
        )}
        {sSelect.status !== "idle" && (
          <Step op="[model_1 select]" title="Direction" produces="r5_2" status={sSelect.status} error={sSelect.error}
            onRetry={image && record && scores ? () => fromSelect(image, record, description, scores).catch(() => {}) : undefined}>
            {selection && <SelectionNote name="r5_2" sel={selection} cls="subj" />}
          </Step>
        )}
        {sGenerate.status !== "idle" && (
          <Step op="[model_2 generate]" generative title="Edit ideas" produces="r25*" status={sGenerate.status} error={sGenerate.error}
            onRetry={image && selection ? () => fromGenerate(image, description, selection).catch(() => {}) : undefined}>
            <IdeaList items={ideas} picked={picked ?? undefined} actionLabel="Apply"
              onPick={(i) => { setResult(undefined); setPicked(i); setRun((n) => n + 1); }} />
          </Step>
        )}
        {picked && image && (
          <>
            <Step op="[human select]" title="Chosen edit" produces="r26"><p className="quote">{picked}</p></Step>
            <EditPipeline image={image} request={picked} runId={run}
              ids={{ edit: "r27", type: "r28", instruction: "r29", out: "r30" }} onResult={(svg, trace) => setResult({ svg, trace })} />
          </>
        )}
      </div>
      <div className="col sticky">
        <h2>Original (r22){result ? " and result (r30)" : ""}</h2>
        {!image && <div className="placeholder">Upload an image to start.</div>}
        {image && (result ? (
          <div className="compare">
            <SvgView svg={image} label="r22 original" />
            <SvgView svg={result.svg} label="r30 result" />
          </div>
        ) : <SvgView svg={image} label="r22" />)}
        {result && (
          <a className="ghost" download="remix.svg" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`}>Download result SVG</a>
        )}
      </div>
    </div>
  );
}
