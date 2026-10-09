// Process 1 (brief → ideas), process 2 (idea → image + caption), process 3 (edit loop), process 4 (copy).
import { useState } from "react";
import { api } from "../api";
import type { ImagePrompts, TermRecord, TermScores, TermSelection } from "../../shared/types";
import { IdeaList, Prose, SelectionNote, Step, SvgView, TermTable, useStep } from "../components/ui";
import { EditPipeline, type EditTrace } from "../components/EditPipeline";
import { CopyPanel } from "../components/CopyPanel";

interface ImageVersion {
  svg: string; // r14
  trace?: EditTrace; // how this version was made (process 3), absent for the first render
}

const EXAMPLE = "Encourage university students to bring reusable coffee cups to campus cafés instead of using disposable ones.";

export function BriefFlow() {
  // process 1
  const [brief, setBrief] = useState(""); // r1
  const [record, setRecord] = useState<TermRecord>(); // r2
  const [scores, setScores] = useState<TermScores>(); // r3 + r4
  const [subject, setSubject] = useState<TermSelection>(); // r5
  const [metaphor, setMetaphor] = useState<TermSelection>(); // r6
  const [ideas, setIdeas] = useState<string[]>([]); // r7*
  // process 2
  const [pickedIdea, setPickedIdea] = useState<string>(); // r8
  const [concept, setConcept] = useState(""); // r9
  const [scene, setScene] = useState(""); // r10
  const [styleNotes, setStyleNotes] = useState(""); // r11
  const [prompts, setPrompts] = useState<ImagePrompts>(); // r12 + r13
  const [versions, setVersions] = useState<ImageVersion[]>([]); // r14 history
  const [current, setCurrent] = useState(0);
  const [caption, setCaption] = useState(""); // r15
  const [captionVersion, setCaptionVersion] = useState(0);
  // process 3
  const [editRequest, setEditRequest] = useState(""); // r16 draft
  const [submittedEdit, setSubmittedEdit] = useState<string | null>(null);
  const [editRun, setEditRun] = useState(0);
  const [compare, setCompare] = useState(false);

  const sExtract = useStep(api.tool1Extract);
  const sAssign = useStep(api.model1Assign);
  const sSelect = useStep(api.model1SelectPair);
  const sGenerate = useStep(api.model2GenerateIdeas);
  const sExpand = useStep(api.model2Expand);
  const sScene = useStep(api.model3ExpandScene);
  const sPrompts = useStep(api.model4TranslatePrompts);
  const sImage = useStep(api.model6GenerateImage);
  const sDescribe = useStep(api.model8Describe);

  const image = versions[current]?.svg;

  const resetFromIdeas = () => {
    setPickedIdea(undefined); setConcept(""); setScene(""); setPrompts(undefined);
    setVersions([]); setCurrent(0); setCaption(""); setSubmittedEdit(null);
    [sExpand, sScene, sPrompts, sImage, sDescribe].forEach((s) => s.reset());
  };

  // ---- process 1: [tool_1 extract] → [model_1 assign] → [model_1 select] → [model_2 generate]~
  const runProcess1 = async () => {
    setRecord(undefined); setScores(undefined); setSubject(undefined); setMetaphor(undefined); setIdeas([]);
    resetFromIdeas();
    [sAssign, sSelect, sGenerate].forEach((s) => s.reset());
    try {
      const r2 = await sExtract.run(brief);
      setRecord(r2);
      if (r2.terms.length < 2) throw new Error("brief too short");
      await fromAssign(r2);
    } catch { /* surfaced in step */ }
  };
  const fromAssign = async (r2: TermRecord) => {
    const s = await sAssign.run({ instruction: brief, record: r2 });
    setScores(s);
    await fromSelect(r2, s);
  };
  const fromSelect = async (r2: TermRecord, s: TermScores) => {
    const sel = await sSelect.run({ instruction: brief, record: r2, scores: s });
    setSubject(sel.subject); setMetaphor(sel.metaphor);
    await fromGenerate(sel.subject, sel.metaphor);
  };
  const fromGenerate = async (r5: TermSelection, r6: TermSelection) => {
    resetFromIdeas();
    setIdeas(await sGenerate.run({ subject: r5, metaphor: r6 }));
  };

  // ---- process 2a: [human select] → [model_2 expand]~ → [model_3 expand]~ (then wait for human specify)
  const pickIdea = async (idea: string) => {
    resetFromIdeas();
    setPickedIdea(idea);
    try { await fromExpand(idea); } catch { /* shown */ }
  };
  const fromExpand = async (idea: string) => {
    setScene(""); sScene.reset();
    const c = await sExpand.run(idea);
    setConcept(c);
    await fromScene(c);
  };
  const fromScene = async (c: string) => setScene(await sScene.run(c));

  // ---- process 2b: [human specify] → [model_4 translate]~ → [model_6 generate]~ → [model_8 translate]~
  const render = async () => {
    try { await fromPrompts(); } catch { /* shown */ }
  };
  const fromPrompts = async () => {
    const p = await sPrompts.run(scene, styleNotes);
    setPrompts(p);
    await fromImage(p);
  };
  const fromImage = async (p: ImagePrompts) => {
    setCaption(""); sDescribe.reset(); setSubmittedEdit(null);
    const svg = await sImage.run(p);
    setVersions([{ svg }]); setCurrent(0);
    await fromDescribe(svg);
  };
  const fromDescribe = async (svg: string) => {
    setCaption(await sDescribe.run(svg));
    setCaptionVersion(0); // r15 is produced from the first render in process 2
  };

  // ---- process 3 loop result: r14 gets a new version; earlier versions kept for compare / revert
  const onEdited = (svg: string, trace: EditTrace) => {
    setVersions((v) => {
      const next = [...v, { svg, trace }];
      setCurrent(next.length - 1);
      return next;
    });
    setEditRequest("");
  };

  const busy = [sExtract, sAssign, sSelect, sGenerate].some((s) => s.status === "running");

  return (
    <div className="flow two-col">
      <div className="col">
        <h2>1 · Brief to ideas</h2>
        <Step op="(r1: instruction language)" title="Your brief">
          <textarea rows={4} value={brief} placeholder={`e.g. ${EXAMPLE}`} onChange={(e) => setBrief(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!brief.trim() || busy} onClick={runProcess1}>Generate ideas</button>
            {!brief && <button className="ghost" onClick={() => setBrief(EXAMPLE)}>Use example</button>}
          </div>
        </Step>
        {sExtract.status !== "idle" && (
          <Step op="[tool_1 extract]" title="Candidate terms" produces="r2" status={sExtract.status} error={sExtract.error} />
        )}
        {sExtract.status === "done" && (
          <Step op="[model_1 assign]" title="Score terms" produces="r3 relevance + r4 concreteness" status={sAssign.status} error={sAssign.error}
            onRetry={record ? () => fromAssign(record).catch(() => {}) : undefined}>
            {record && <TermTable record={record} scores={scores}
              selections={[subject && { name: "subject r5", sel: subject, cls: "subj" }, metaphor && { name: "metaphor r6", sel: metaphor, cls: "meta" }].filter(Boolean) as never} />}
          </Step>
        )}
        {sSelect.status !== "idle" && (
          <Step op="[model_1 select]" title="Pick subject and metaphor" produces="r5 + r6" status={sSelect.status} error={sSelect.error}
            onRetry={record && scores ? () => fromSelect(record, scores).catch(() => {}) : undefined}>
            {subject && <SelectionNote name="subject r5" sel={subject} cls="subj" />}
            {metaphor && <SelectionNote name="metaphor r6" sel={metaphor} cls="meta" />}
          </Step>
        )}
        {sGenerate.status !== "idle" && (
          <Step op="[model_2 generate]" generative title="Concept ideas" produces="r7*" status={sGenerate.status} error={sGenerate.error}
            onRetry={subject && metaphor ? () => fromGenerate(subject, metaphor).catch(() => {}) : undefined}>
            <IdeaList items={ideas} picked={pickedIdea} onPick={pickIdea} actionLabel="Develop" />
          </Step>
        )}

        {pickedIdea && (
          <>
            <h2>2 · Idea to image</h2>
            <Step op="[human select]" title="Selected idea" produces="r8"><p className="quote">{pickedIdea}</p></Step>
            <Step op="[model_2 expand]" generative title="Concept" produces="r9" status={sExpand.status} error={sExpand.error}
              onRetry={() => fromExpand(pickedIdea).catch(() => {})}>
              {concept && <Prose text={concept} />}
            </Step>
            {sScene.status !== "idle" && (
              <Step op="[model_3 expand]" generative title="Visual scene" produces="r10" status={sScene.status} error={sScene.error}
                onRetry={concept ? () => fromScene(concept).catch(() => {}) : undefined}>
                {scene && <Prose text={scene} />}
              </Step>
            )}
            {scene && (
              <Step op="[human specify]" title="Style and direction" produces="r11">
                <textarea rows={3} value={styleNotes} placeholder="e.g. flat poster style, warm earthy palette, lots of negative space, no people"
                  onChange={(e) => setStyleNotes(e.target.value)} />
                <button className="primary" onClick={render} disabled={sPrompts.status === "running" || sImage.status === "running"}>
                  {versions.length ? "Re-render image" : "Render image"}
                </button>
              </Step>
            )}
            {sPrompts.status !== "idle" && (
              <Step op="[model_4 translate]" generative title="Image prompts" produces="r12 + r13" status={sPrompts.status} error={sPrompts.error}
                onRetry={() => fromPrompts().catch(() => {})}>
                {prompts && (
                  <dl className="kv">
                    <dt>prompt (r12)</dt><dd className="mono">{prompts.imagePrompt}</dd>
                    <dt>negative (r13)</dt><dd className="mono">{prompts.negativePrompt || "—"}</dd>
                  </dl>
                )}
              </Step>
            )}
            {sImage.status !== "idle" && (
              <Step op="[model_6 generate]" generative title="Render" produces="r14" status={sImage.status} error={sImage.error}
                onRetry={prompts ? () => fromImage(prompts).catch(() => {}) : undefined} />
            )}
            {sDescribe.status !== "idle" && (
              <Step op="[model_8 translate]" generative title="Caption" produces="r15" status={sDescribe.status} error={sDescribe.error}
                onRetry={versions[0] ? () => fromDescribe(versions[0].svg).catch(() => {}) : undefined}>
                {caption && <Prose text={caption} />}
              </Step>
            )}
          </>
        )}
      </div>

      <div className="col sticky">
        <h2>Image (r14)</h2>
        {!image && <div className="placeholder">{sImage.status === "running" ? "Drawing…" : "The image appears here after rendering."}</div>}
        {image && (
          <>
            {compare && current > 0 ? (
              <div className="compare">
                <SvgView svg={versions[current - 1].svg} label={`v${current}`} />
                <SvgView svg={image} label={`v${current + 1}`} />
              </div>
            ) : (
              <SvgView svg={image} />
            )}
            <div className="versions">
              {versions.map((v, i) => (
                <button key={i} className={i === current ? "on" : ""} title={v.trace?.request ?? "first render"} onClick={() => setCurrent(i)}>
                  v{i + 1}
                </button>
              ))}
              {current > 0 && <label><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> compare with previous</label>}
              <a className="ghost" download={`image-v${current + 1}.svg`} href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`}>Download SVG</a>
            </div>
            {versions[current].trace && <p className="muted small">v{current + 1}: “{versions[current].trace!.request}” → {versions[current].trace!.editType}</p>}

            <h2>3 · Edit loop</h2>
            <Step op="[human specify]" title="Request a change" produces="r16">
              <textarea rows={2} value={editRequest} placeholder="e.g. make the background a sunset gradient" onChange={(e) => setEditRequest(e.target.value)} />
              <button className="primary" disabled={!editRequest.trim()} onClick={() => { setSubmittedEdit(editRequest.trim()); setEditRun((n) => n + 1); }}>
                {versions.length > 1 ? "Edit again" : "Apply edit"}
              </button>
              <p className="muted small">Edits apply to the version shown (v{current + 1}); each result becomes a new version.</p>
            </Step>
            <EditPipeline image={image} request={submittedEdit} runId={editRun}
              ids={{ edit: "r17", type: "r18", instruction: "r19", out: "r14 (new version)" }} onResult={onEdited} />

            {caption && (
              <>
                <h2>4 · Copy</h2>
                {captionVersion !== current && <p className="muted small">The caption r15 describes v{captionVersion + 1}; copy is written from it and the image shown.</p>}
                <CopyPanel image={image} caption={caption} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
