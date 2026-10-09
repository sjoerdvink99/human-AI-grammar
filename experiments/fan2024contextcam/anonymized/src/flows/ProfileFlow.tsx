// Process 6: (r31 document) → [model_5 extract]~ → (r32 profile)
// Process 7: (r32 + r33) → [tool_1 extract] → r34 → [model_1 select] → r35 → [model_2 generate]~ → r36* → [human select] → r37 → [model_3 expand]~ → r38
import { useEffect, useState } from "react";
import { api } from "../api";
import type { Profile, TermRecord, TermSelection } from "../../shared/types";
import { CopyButton, IdeaList, Prose, SelectionNote, Step, TermTable, useStep } from "../components/ui";

const STORE = "systemx.profiles";
const loadProfiles = (): Profile[] => { try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch { return []; } };

function ProfileCard({ p }: { p: Profile }) {
  return (
    <dl className="kv profile">
      <dt>name</dt><dd><strong>{p.name}</strong></dd>
      <dt>summary</dt><dd>{p.summary}</dd>
      <dt>audience</dt><dd>{p.audience || "—"}</dd>
      <dt>values</dt><dd>{p.values.join(" · ") || "—"}</dd>
      <dt>tone</dt><dd>{p.tone || "—"}</dd>
      <dt>keywords</dt><dd>{p.keywords.map((k) => <span key={k} className="chip off">{k}</span>)}</dd>
      <dt>palette</dt><dd>{p.palette.length ? p.palette.map((c) => <span key={c} className="swatch" style={{ background: c }} title={c} />) : "—"}</dd>
    </dl>
  );
}

export function ProfileFlow() {
  const [doc, setDoc] = useState(""); // r31
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);
  const [active, setActive] = useState<number>(-1);
  const profile = profiles[active]; // r32
  const [request, setRequest] = useState(""); // r33
  const [record, setRecord] = useState<TermRecord>(); // r34
  const [selection, setSelection] = useState<TermSelection>(); // r35
  const [ideas, setIdeas] = useState<string[]>([]); // r36*
  const [picked, setPicked] = useState<string>(); // r37
  const [concept, setConcept] = useState(""); // r38

  const s5 = useStep(api.model5ExtractProfile);
  const sExtract = useStep(api.tool1Extract);
  const sSelect = useStep(api.model1SelectOne);
  const sGenerate = useStep(api.model2GenerateIdeas);
  const sExpand = useStep(api.model3ExpandConcept);

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(profiles)), [profiles]);

  const resetP7 = () => {
    setRecord(undefined); setSelection(undefined); setIdeas([]); setPicked(undefined); setConcept("");
    [sExtract, sSelect, sGenerate, sExpand].forEach((s) => s.reset());
  };

  // ---- process 6
  const extractProfile = async () => {
    try {
      const p = await s5.run(doc);
      setProfiles((ps) => { const next = [...ps, p]; setActive(next.length - 1); return next; });
      resetP7();
    } catch { /* shown */ }
  };

  // ---- process 7
  const runP7 = async () => {
    if (!profile) return;
    resetP7();
    try {
      const r34 = await sExtract.run(request, profile);
      setRecord(r34);
      await fromSelect(profile, r34);
    } catch { /* shown */ }
  };
  const fromSelect = async (p: Profile, r34: TermRecord) => {
    const sel = await sSelect.run({ record: r34, profile: p, instruction: request });
    setSelection(sel);
    await fromGenerate(p, sel);
  };
  const fromGenerate = async (p: Profile, sel: TermSelection) => {
    setPicked(undefined); setConcept(""); sExpand.reset();
    setIdeas(await sGenerate.run({ subject: sel, profile: p }));
  };
  const pick = async (idea: string) => {
    if (!profile) return;
    setPicked(idea); setConcept("");
    try { setConcept(await sExpand.run(profile, idea)); } catch { /* shown */ }
  };

  return (
    <div className="flow two-col">
      <div className="col">
        <h2>6 · Document to profile</h2>
        <Step op="(r31: artifact language)" title="Source document">
          <textarea rows={8} value={doc} placeholder="Paste an about page, brand guide, product description or bio…" onChange={(e) => setDoc(e.target.value)} />
          <button className="primary" disabled={doc.trim().length < 40 || s5.status === "running"} onClick={extractProfile}>Extract profile</button>
        </Step>
        {s5.status !== "idle" && (
          <Step op="[model_5 extract]" generative title="Profile" produces="r32" status={s5.status} error={s5.error} onRetry={extractProfile} />
        )}
        {profiles.length > 0 && (
          <Step op="(r32: artifact record)" title="Saved profiles">
            <div className="row wrap">
              {profiles.map((p, i) => (
                <button key={i} className={i === active ? "on" : "ghost"} onClick={() => { setActive(i); resetP7(); }}>{p.name}</button>
              ))}
              {profile && (
                <button className="ghost danger" onClick={() => { setProfiles((ps) => ps.filter((_, i) => i !== active)); setActive(-1); resetP7(); }}>Delete</button>
              )}
            </div>
            {profile && <ProfileCard p={profile} />}
          </Step>
        )}
      </div>

      <div className="col">
        <h2>7 · Ideas for a profile</h2>
        {!profile && <div className="placeholder">Extract or choose a profile first.</div>}
        {profile && (
          <>
            <Step op="(r33: instruction language)" title={`Request for ${profile.name}`}>
              <textarea rows={3} value={request} placeholder="e.g. a launch campaign visual for our new autumn product line" onChange={(e) => setRequest(e.target.value)} />
              <button className="primary" disabled={!request.trim() || sExtract.status === "running" || sSelect.status === "running" || sGenerate.status === "running"} onClick={runP7}>Generate ideas</button>
            </Step>
            {sExtract.status !== "idle" && (
              <Step op="[tool_1 extract]" title="Candidate terms (request + profile)" produces="r34" status={sExtract.status} error={sExtract.error}>
                {record && <TermTable record={record} selections={selection ? [{ name: "r35", sel: selection, cls: "subj" }] : []} />}
              </Step>
            )}
            {sSelect.status !== "idle" && (
              <Step op="[model_1 select]" title="Focus terms" produces="r35" status={sSelect.status} error={sSelect.error}
                onRetry={record ? () => fromSelect(profile, record).catch(() => {}) : undefined}>
                {selection && <SelectionNote name="r35" sel={selection} cls="subj" />}
              </Step>
            )}
            {sGenerate.status !== "idle" && (
              <Step op="[model_2 generate]" generative title="Ideas" produces="r36*" status={sGenerate.status} error={sGenerate.error}
                onRetry={selection ? () => fromGenerate(profile, selection).catch(() => {}) : undefined}>
                <IdeaList items={ideas} picked={picked} onPick={pick} actionLabel="Expand" />
              </Step>
            )}
            {picked && (
              <Step op="[model_3 expand]" generative title="Concept" produces="r38" status={sExpand.status} error={sExpand.error} onRetry={() => pick(picked)}>
                {concept && <><Prose text={concept} /><CopyButton text={concept} /></>}
              </Step>
            )}
          </>
        )}
      </div>
    </div>
  );
}
