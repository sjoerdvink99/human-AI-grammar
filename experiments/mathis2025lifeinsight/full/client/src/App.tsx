import { useCallback, useEffect, useRef, useState } from "react";
import { startCamera, captureSnapshot } from "./tools/camera.ts";
import { listen, speechRecognitionSupported, type ListenSession } from "./tools/speech.ts";
import { blurFaces, preloadFaceDetector } from "./tools/blurFaces.ts";
import { speak, stopSpeaking, earcon } from "./tools/tts.ts";
import { DEFAULT_SYSTEM_PROMPT, loadSystemPrompt, saveSystemPrompt } from "./systemPrompt.ts";

type Phase = "idle" | "listening" | "transcribing" | "blurring" | "answering" | "speaking";

/** One round of the Visual querying process. Earlier rounds are kept for review/replay. */
interface Round {
  id: number;
  time: Date;
  snapshot2: string;              // snapshot_2 (faces blurred) — what the model saw
  faces: number;
  spokenQuestionUrl: string | null; // spoken_question_1
  question: string;               // question_1
  answer?: string;                // answer_1
  error?: string;
}

const PHASE_TEXT: Record<Phase, string> = {
  idle: "Ready. Press the button, then ask your question.",
  listening: "Listening… ask your question. Press again to finish.",
  transcribing: "Transcribing your question…",
  blurring: "Blurring faces for privacy…",
  answering: "Thinking about your question…",
  speaking: "Speaking the answer. Press to interrupt and ask again.",
};

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [status, setStatus] = useState(PHASE_TEXT.idle);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [systemPrompt, setSystemPrompt] = useState(loadSystemPrompt);
  const [rate, setRate] = useState(() => Number(localStorage.getItem("systemx.rate") ?? 1.1));
  const [typedQuestion, setTypedQuestion] = useState("");
  const sessionRef = useRef<ListenSession | null>(null);
  const typedResolver = useRef<((q: string) => void) | null>(null);
  const typedInputRef = useRef<HTMLInputElement>(null);
  const phaseRef = useRef<Phase>("idle");
  const sttSupported = speechRecognitionSupported();

  const go = (p: Phase, text = PHASE_TEXT[p]) => { phaseRef.current = p; setPhase(p); setStatus(text); };

  useEffect(() => {
    if (videoRef.current) {
      startCamera(videoRef.current).catch((e) => setCameraError(`Camera unavailable: ${e.message ?? e}`));
    }
    preloadFaceDetector();
  }, []);

  useEffect(() => { saveSystemPrompt(systemPrompt); }, [systemPrompt]);
  useEffect(() => { localStorage.setItem("systemx.rate", String(rate)); }, [rate]);

  const say = useCallback((text: string) => speak(text, { rate }), [rate]);

  const fail = useCallback(async (message: string, roundId?: number) => {
    earcon("error");
    if (roundId !== undefined) setRounds((rs) => rs.map((r) => (r.id === roundId ? { ...r, error: message } : r)));
    go("speaking", message);
    await say(message);
    if (phaseRef.current === "speaking") go("idle");
  }, [say]);

  /** The whole process: [human specify] -> [tool_1 translate] -> [tool_2 modify] -> [model generate]~ -> [tool_3 translate]. */
  const startQuery = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    stopSpeaking();

    // snapshot_1: captured at the button press.
    let snapshot1: string;
    try { snapshot1 = captureSnapshot(video); } catch (e: any) { return fail(e.message); }
    earcon("capture");

    // [human specify] -> spoken_question_1, then [tool_1 translate] -> question_1
    let question = "";
    let spokenQuestion: Blob | null = null;
    go("listening");
    if (sttSupported) {
      earcon("listening");
      try {
        const session = listen();
        sessionRef.current = session;
        go("listening");
        const result = await session.done;
        go("transcribing");
        question = result.question;
        spokenQuestion = result.spokenQuestion;
      } catch (e: any) {
        return fail(e.message);
      } finally {
        sessionRef.current = null;
      }
    } else {
      go("listening", "Speech recognition is unavailable in this browser. Type your question and press Enter.");
      setTimeout(() => typedInputRef.current?.focus(), 0);
      question = await new Promise<string>((resolve) => (typedResolver.current = resolve));
      typedResolver.current = null;
    }
    if (!question.trim()) return fail("I didn't hear a question. Press the button and try again.");

    // [tool_2 modify]: snapshot_1 -> snapshot_2 (faces blurred) before anything leaves the device.
    go("blurring");
    let snapshot2: string, faces: number;
    try { ({ snapshot2, faces } = await blurFaces(snapshot1)); }
    catch (e: any) { return fail(`Privacy filter failed, so the photo was not sent. ${e.message ?? ""}`); }

    const id = Date.now();
    setRounds((rs) => [{
      id, time: new Date(), snapshot2, faces, question,
      spokenQuestionUrl: spokenQuestion ? URL.createObjectURL(spokenQuestion) : null,
    }, ...rs]);

    // [model generate]~ : snapshot_2 + system_prompt_1 + question_1 -> answer_1
    go("answering");
    const ticker = setInterval(() => earcon("working"), 1500);
    let answer: string;
    try {
      const res = await fetch("/api/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: snapshot2, systemPrompt: systemPrompt || DEFAULT_SYSTEM_PROMPT, question }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.answer !== "string") throw new Error(body.error ?? `Server error ${res.status}`);
      answer = body.answer;
    } catch (e: any) {
      clearInterval(ticker);
      return fail(`Sorry, I couldn't get an answer. ${e.message ?? ""}`, id);
    }
    clearInterval(ticker);
    setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, answer } : r)));

    // [tool_3 translate]: answer_1 -> spoken_answer_1
    go("speaking");
    await say(answer);
    if (phaseRef.current === "speaking") go("idle", "Ready. Press the button to ask another question.");
  }, [fail, say, sttSupported, systemPrompt]);

  /** The single-click interface. */
  const onPress = useCallback(() => {
    switch (phaseRef.current) {
      case "idle": startQuery(); break;
      case "listening": sessionRef.current?.stop(); break;
      case "speaking": stopSpeaking(); startQuery(); break;
      default: earcon("working"); setStatus("Still working on your last question…");
    }
  }, [startQuery]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("textarea, input, select, button, summary, audio")) return;
      if (e.code === "Space" || e.code === "Enter") { e.preventDefault(); onPress(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPress]);

  const busy = phase === "transcribing" || phase === "blurring" || phase === "answering";

  return (
    <main>
      <h1 className="sr-only">System X visual assistant</h1>
      <section className="viewfinder" aria-label="Camera">
        <video ref={videoRef} playsInline muted aria-hidden="true" />
        {cameraError && <p className="error" role="alert">{cameraError}</p>}
      </section>

      <button
        className={`main-button phase-${phase}`}
        onClick={onPress}
        aria-describedby="status"
        disabled={!!cameraError}
      >
        {phase === "idle" && "Capture & ask"}
        {phase === "listening" && "Done asking"}
        {busy && "Working…"}
        {phase === "speaking" && "Ask again"}
      </button>

      <p id="status" className="status" role="status" aria-live="polite">{status}</p>

      {!sttSupported && phase === "listening" && (
        <form
          className="typed"
          onSubmit={(e) => { e.preventDefault(); typedResolver.current?.(typedQuestion); setTypedQuestion(""); }}
        >
          <label htmlFor="typed-q">Your question</label>
          <input id="typed-q" ref={typedInputRef} value={typedQuestion} onChange={(e) => setTypedQuestion(e.target.value)} />
          <button type="submit">Ask</button>
        </form>
      )}

      <section className="history" aria-label="Previous questions">
        <h2>Questions and answers</h2>
        {rounds.length === 0 && <p className="muted">No questions yet.</p>}
        <ol>
          {rounds.map((r) => (
            <li key={r.id} className="round">
              <img src={r.snapshot2} alt={`Photo sent to the assistant${r.faces ? `, ${r.faces} face${r.faces > 1 ? "s" : ""} blurred` : ""}`} />
              <div>
                <p className="time">{r.time.toLocaleTimeString()} · {r.faces} face{r.faces === 1 ? "" : "s"} blurred</p>
                <p><strong>You asked:</strong> {r.question}</p>
                {r.spokenQuestionUrl && <audio controls src={r.spokenQuestionUrl} aria-label="Recording of your question" />}
                {r.answer && (
                  <>
                    <p className="answer"><strong>Answer:</strong> {r.answer}</p>
                    <button className="secondary" onClick={() => say(r.answer!)}>Replay answer</button>
                  </>
                )}
                {!r.answer && !r.error && <p className="muted">Waiting for answer…</p>}
                {r.error && <p className="error">{r.error}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <details className="settings">
        <summary>Settings</summary>
        <label htmlFor="sys">System prompt (instructions to the assistant)</label>
        <textarea id="sys" rows={12} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
        <button className="secondary" onClick={() => setSystemPrompt(DEFAULT_SYSTEM_PROMPT)}>Reset to default</button>
        <label htmlFor="rate">Speech rate: {rate.toFixed(1)}×</label>
        <input id="rate" type="range" min={0.6} max={2} step={0.1} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
      </details>
    </main>
  );
}
