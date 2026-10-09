import { useCallback, useMemo, useRef, useState } from "react";
import type { Annotation, CollectionImage, SessionSummary, Turn } from "./types.ts";
import { AnnotationCanvas } from "./components/AnnotationCanvas.tsx";
import { StepLog, type StepEntry } from "./components/StepLog.tsx";
import { generateDemo, DEMO_COLLECTION_NAME } from "./tools/demo.ts";
import { fileToCollectionImage } from "./tools/canvas.ts";
import {
  runProcess1,
  runProcess2Opening,
  runProcess2Round,
  runProcess3,
  type Process1Result,
  type Report,
  type TutorUtterance,
} from "./processes.ts";
import { play } from "./api.ts";
import { speechRecognitionAvailable, useVoiceAnswer } from "./hooks/useVoiceAnswer.ts";

type TutorPhase = "idle" | "busy" | "answer" | "review" | "ended";

type ChatItem =
  | { kind: "tutor"; u: TutorUtterance }
  | { kind: "learner"; id: string; audioId: string; text: string; audioUrl: string | null };

interface PastSession {
  image: CollectionImage;
  overlaySrc: string;
  transcript: Turn[];
  summary: SessionSummary;
}

function useSteps(): [StepEntry[], Report, () => void] {
  const [steps, setSteps] = useState<StepEntry[]>([]);
  const report: Report = useCallback((key, label, status, detail) => {
    setSteps((prev) => {
      const i = prev.findIndex((s) => s.key === key);
      const entry = { key, label, status, detail };
      if (i < 0) return [...prev, entry];
      const copy = prev.slice();
      copy[i] = entry;
      return copy;
    });
  }, []);
  return [steps, report, useCallback(() => setSteps([]), [])];
}

export default function App() {
  // r1, r2
  const [collectionName, setCollectionName] = useState("My collection");
  const [r1, setR1] = useState<CollectionImage[]>([]);
  const [r2, setR2] = useState<Annotation[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studied, setStudied] = useState<string[]>([]);

  // process 1
  const [p1, setP1] = useState<Process1Result | null>(null);
  const [p1Busy, setP1Busy] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [steps1, report1, clear1] = useSteps();

  // process 2
  const [phase, setPhase] = useState<TutorPhase>("idle");
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [r17, setR17] = useState<Turn[]>([]);
  const lastTutor = useRef<TutorUtterance | null>(null);
  const [round, setRound] = useState(1);
  const [draft, setDraft] = useState<{ audioUrl: string | null; text: string } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [steps2, report2, clear2] = useSteps();
  const voice = useVoiceAnswer();

  // process 3
  const [r24, setR24] = useState<CollectionImage | null>(null);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [steps3, report3, clear3] = useSteps();
  const [past, setPast] = useState<PastSession[]>([]);

  const [error, setError] = useState<string | null>(null);
  const annotatedIds = useMemo(() => new Set(r2.map((a) => a.imageId)), [r2]);
  const editing = r1.find((i) => i.id === editingId) ?? null;

  const say = useCallback(async (u: TutorUtterance) => {
    setChat((c) => [...c, { kind: "tutor", u }]);
    setSpeaking(true);
    await play(u.audioUrl, u.text);
    setSpeaking(false);
  }, []);

  // ---------------------------------------------------------------- collection (r1, r2)
  const loadDemo = () => {
    const { images, annotations } = generateDemo();
    setR1(images);
    setR2(annotations);
    setCollectionName(DEMO_COLLECTION_NAME);
    setEditingId(images[0].id);
    resetAll();
  };
  const upload = async (files: FileList | null) => {
    if (!files) return;
    const imgs = await Promise.all([...files].filter((f) => f.type.startsWith("image/")).map(fileToCollectionImage));
    setR1((prev) => [...prev, ...imgs]);
    if (!editingId && imgs[0]) setEditingId(imgs[0].id);
  };
  const removeImage = (id: string) => {
    setR1((prev) => prev.filter((i) => i.id !== id));
    setR2((prev) => prev.filter((a) => a.imageId !== id));
    if (editingId === id) setEditingId(null);
  };

  const resetTutor = () => {
    setPhase("idle");
    setChat([]);
    setR17([]);
    setRound(1);
    setDraft(null);
    lastTutor.current = null;
    setSummary(null);
    clear2();
    clear3();
  };
  const resetAll = () => {
    setP1(null);
    setR24(null);
    setStudied([]);
    setPast([]);
    clear1();
    resetTutor();
  };

  // ---------------------------------------------------------------- process 1
  const runP1 = async (preferred: CollectionImage | null) => {
    setError(null);
    setP1Busy(true);
    clear1();
    resetTutor();
    try {
      const res = await runProcess1(r1, r2, studied, preferred, report1);
      setP1(res);
      setR24(null);
      setShowOverlay(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setP1Busy(false);
    }
  };

  // ---------------------------------------------------------------- process 2
  const startTutoring = async () => {
    if (!p1) return;
    setError(null);
    resetTutor();
    setPhase("busy");
    try {
      const { question } = await runProcess2Opening(p1.r5, p1.r8, collectionName, report2, say);
      lastTutor.current = question;
      setPhase("answer");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("idle");
    }
  };

  const startRecording = async () => {
    setDraft(null);
    await voice.start();
  };
  const stopRecording = async () => {
    const a = await voice.stop();
    setDraft({ audioUrl: a.audioUrl, text: a.transcript });
    setPhase("review");
  };

  const sendAnswer = async () => {
    if (!p1 || !draft || !draft.text.trim() || !lastTutor.current) return;
    setError(null);
    const n = round;
    setChat((c) => [
      ...c,
      { kind: "learner", id: `r16_${n}`, audioId: `r15_${n}`, text: draft.text.trim(), audioUrl: draft.audioUrl },
    ]);
    setPhase("busy");
    const answer = draft;
    setDraft(null);
    try {
      const { r17: next, utterance } = await runProcess2Round(
        r17, lastTutor.current, answer.text.trim(), answer.audioUrl, n, p1.r5, p1.r8, collectionName,
        report2, setR17, say,
      );
      setR17(next);
      lastTutor.current = utterance;
      setRound(n + 1);
      setPhase("answer");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDraft(answer);
      setChat((c) => c.slice(0, -1));
      setPhase("review");
    }
  };

  // ---------------------------------------------------------------- process 3
  const endRound = async () => {
    if (!p1) return;
    setError(null);
    setPhase("busy");
    clear3();
    try {
      const studiedNow = studied.includes(p1.r5.id) ? studied : [...studied, p1.r5.id];
      const res = await runProcess3(r17, p1.r5, r1, r2, studiedNow, collectionName, report3, say);
      setStudied(studiedNow);
      setSummary(res.r22);
      setR24(res.r24 ?? null);
      setPast((p) => [...p, { image: p1.r5, overlaySrc: p1.r8.src, transcript: r17, summary: res.r22 }]);
      setPhase("ended");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("answer");
    }
  };

  const replay = async (url: string | null, text: string) => {
    setSpeaking(true);
    await play(url, text);
    setSpeaking(false);
  };

  const learnerTurns = r17.filter((t) => t.speaker === "learner").length;

  return (
    <div className="app">
      <header>
        <h1>Region Tutor</h1>
        <span className="sub">annotate → detect → talk it through → next image</span>
        {error && (
          <div className="error" role="alert">
            {error} <button onClick={() => setError(null)}>dismiss</button>
          </div>
        )}
      </header>

      <main>
        {/* ------------------------------------------------ left: r1 + r2 */}
        <section className="col collection">
          <h2>Collection <small>r1 · annotations r2</small></h2>
          <input
            className="collection-name"
            value={collectionName}
            onChange={(e) => setCollectionName(e.target.value)}
            aria-label="Collection name"
          />
          <div className="row">
            <button onClick={loadDemo}>Load demo set</button>
            <label className="button">
              Upload images
              <input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
            </label>
          </div>
          <div className="thumbs">
            {r1.map((img) => (
              <div
                key={img.id}
                className={`thumb ${img.id === editingId ? "active" : ""} ${img.id === p1?.r5.id ? "studying" : ""}`}
                onClick={() => setEditingId(img.id)}
                title={img.name}
              >
                <img src={img.src} alt={img.name} />
                <div className="badges">
                  {annotatedIds.has(img.id) && <span className="badge ann">{r2.filter((a) => a.imageId === img.id).length} box</span>}
                  {studied.includes(img.id) && <span className="badge done">studied</span>}
                  {img.id === r24?.id && <span className="badge next">next</span>}
                </div>
                <button className="x" title="Remove image" onClick={(e) => { e.stopPropagation(); removeImage(img.id); }}>×</button>
              </div>
            ))}
            {!r1.length && <p className="hint">Load the demo set or upload images to begin.</p>}
          </div>
          {editing && (
            <div className="editor">
              <h3>Annotate {editing.name}</h3>
              <p className="hint">Drag to mark a region of interest. Annotated images train the detector.</p>
              <AnnotationCanvas
                image={editing}
                annotations={r2}
                onAdd={(a) => setR2((p) => [...p, a])}
                onRemove={(id) => setR2((p) => p.filter((a) => a.id !== id))}
              />
              {annotatedIds.has(editing.id) && (
                <button className="link" onClick={() => setR2((p) => p.filter((a) => a.imageId !== editing.id))}>
                  clear boxes on this image
                </button>
              )}
            </div>
          )}
        </section>

        {/* ------------------------------------------------ middle: process 1 */}
        <section className="col detect">
          <h2>Detector <small>process 1</small></h2>
          <div className="row">
            <button className="primary" disabled={p1Busy || !r1.length || !r2.length} onClick={() => runP1(null)}>
              {p1Busy ? "Running…" : p1 ? "Retrain & detect" : "Train & detect"}
            </button>
            <span className="hint">{annotatedIds.size} annotated / {r1.length} images</span>
          </div>
          <StepLog steps={steps1} />
          {p1 && (
            <>
              <div className="model-card">
                <b>Detector r4</b>: trained on {p1.r4.trainedOn.images} image(s), {p1.r4.trainedOn.patches} patches
                ({p1.r4.trainedOn.positives} positive) · accuracy {(p1.r4.metrics.accuracy * 100).toFixed(1)}% ·
                precision {(p1.r4.metrics.precision * 100).toFixed(0)}% · recall {(p1.r4.metrics.recall * 100).toFixed(0)}%
              </div>
              <div className="viewer">
                <div className="viewer-head">
                  <b>{p1.r5.name}</b> <small>r5</small>
                  <label>
                    <input type="checkbox" checked={showOverlay} onChange={(e) => setShowOverlay(e.target.checked)} />
                    overlay r8
                  </label>
                </div>
                <img src={showOverlay ? p1.r8.src : p1.r5.src} alt={p1.r5.name} />
              </div>
              <table className="regions">
                <thead>
                  <tr><th>#</th><th>position</th><th>area</th><th>confidence</th></tr>
                </thead>
                <tbody>
                  {p1.r7.map((r) => (
                    <tr key={r.index}>
                      <td>{r.index}</td>
                      <td>{r.position}</td>
                      <td>{(r.areaFraction * 100).toFixed(1)}%</td>
                      <td><span className="bar" style={{ width: `${r.meanScore * 60}px` }} /> {r.meanScore.toFixed(2)}</td>
                    </tr>
                  ))}
                  {!p1.r7.length && <tr><td colSpan={4} className="hint">No regions above threshold (r7 empty).</td></tr>}
                </tbody>
              </table>
            </>
          )}
          {past.length > 0 && (
            <details className="past">
              <summary>Earlier images ({past.length})</summary>
              {past.map((s, i) => (
                <div key={i} className="past-item">
                  <img src={s.overlaySrc} alt={s.image.name} />
                  <div>
                    <b>{s.image.name}</b>
                    <p>{s.summary.summary}</p>
                    <details>
                      <summary>transcript ({s.transcript.length} turns)</summary>
                      {s.transcript.map((t, j) => <p key={j}><b>{t.speaker}:</b> {t.text}</p>)}
                    </details>
                  </div>
                </div>
              ))}
            </details>
          )}
        </section>

        {/* ------------------------------------------------ right: processes 2 & 3 */}
        <section className="col tutor">
          <h2>Voice tutor <small>processes 2 & 3</small></h2>
          {!p1 && <p className="hint">Run the detector first; the tutor talks about the selected image and its overlay.</p>}
          {p1 && phase === "idle" && (
            <button className="primary" onClick={startTutoring}>Start tutoring on {p1.r5.name}</button>
          )}

          <div className="chat">
            {chat.map((m, i) =>
              m.kind === "tutor" ? (
                <div key={i} className="msg tutor">
                  <div className="meta">tutor · {m.u.id} / {m.u.audioId}</div>
                  <p>{m.u.text}</p>
                  {m.u.audioUrl ? <audio controls src={m.u.audioUrl} /> : (
                    <button className="link" onClick={() => replay(null, m.u.text)}>▶ speak again</button>
                  )}
                </div>
              ) : (
                <div key={i} className="msg learner">
                  <div className="meta">you · {m.audioId} → {m.id}</div>
                  <p>{m.text}</p>
                  {m.audioUrl && <audio controls src={m.audioUrl} />}
                </div>
              ),
            )}
            {phase === "busy" && <div className="msg tutor thinking">tutor is thinking…</div>}
          </div>

          {(phase === "answer" || phase === "review") && (
            <div className="answer">
              <div className="row">
                {!voice.recording ? (
                  <button className="rec" disabled={speaking} onClick={startRecording}>● Record answer</button>
                ) : (
                  <button className="rec on" onClick={stopRecording}>■ Stop</button>
                )}
                {!speechRecognitionAvailable() && <span className="hint">no speech recognition in this browser</span>}
              </div>
              {voice.recording && <p className="interim">{voice.interim || "listening…"}</p>}
              {voice.error && <p className="hint warn">{voice.error}</p>}
              {!voice.recording && (
                <>
                  <label className="hint">Transcript r16_{round} (edit if the recognizer misheard):</label>
                  <textarea
                    rows={3}
                    value={draft?.text ?? ""}
                    placeholder="Your answer…"
                    onChange={(e) => {
                      setDraft({ audioUrl: draft?.audioUrl ?? null, text: e.target.value });
                      setPhase("review");
                    }}
                  />
                  {draft?.audioUrl && <audio controls src={draft.audioUrl} />}
                  <div className="row">
                    <button className="primary" disabled={!draft?.text.trim()} onClick={sendAnswer}>Send answer</button>
                    <button disabled={learnerTurns === 0} onClick={endRound}
                      title={learnerTurns === 0 ? "Answer at least once first" : ""}>
                      End round & summarize
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <StepLog steps={[...steps2, ...steps3]} />

          {phase === "ended" && summary && (
            <div className="summary">
              <h3>Session summary <small>r22</small></h3>
              <p>{summary.summary}</p>
              {summary.reason && <p className="hint">{summary.reason}</p>}
              {r24 ? (
                <button className="primary" disabled={p1Busy} onClick={() => runP1(r24)}>
                  Study next image: {r24.name} <small>(r24 → process 1)</small>
                </button>
              ) : (
                <p className="hint">No other image left in the collection.</p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
