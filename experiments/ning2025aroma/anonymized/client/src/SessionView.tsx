import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type ClipSelection,
  type DialogueEntry,
  type Evaluation,
  type HistoryMatch,
  type MatchedContext,
  type Session,
  type VideoDetail,
} from "./api";
import { applyAction, parsePlaybackCommand, playClip, type Clip, type PlaybackAction } from "./tool5";
import { getRate, setRate, speak, stopSpeaking } from "./tts";
import { useRecorder } from "./useRecorder";
import { Webcam, type WebcamHandle } from "./Webcam";

type Mode = "ask" | "refine" | "history" | "find" | "player";
const MODES: { mode: Mode; key: string; label: string; hint: string; process: string }[] = [
  { mode: "ask", key: "a", label: "Ask", hint: "Ask a question about the video or your work", process: "P3" },
  { mode: "refine", key: "r", label: "Refine answer", hint: "Ask for the last answer shorter, simpler, again…", process: "P4" },
  { mode: "history", key: "h", label: "Session history", hint: "Ask what you did or heard earlier", process: "P5" },
  { mode: "find", key: "f", label: "Find in video", hint: "Ask to be shown a part of the video", process: "P6" },
  { mode: "player", key: "p", label: "Player", hint: "play, pause, replay, slower, faster, back, forward, stop", process: "P7" },
];

type Turn =
  | { id: number; kind: "checkin"; pending: boolean; error?: string; snapshotUrl?: string; r10?: string; r11?: Evaluation; r12?: string }
  | { id: number; kind: "ask"; pending: boolean; error?: string; r15: string; r16?: string; r17?: MatchedContext; r18?: string; entry?: DialogueEntry }
  | { id: number; kind: "refine"; pending: boolean; error?: string; r22: string; r23?: string; text?: string; entryId: string }
  | { id: number; kind: "history"; pending: boolean; error?: string; r26: string; r27?: HistoryMatch; r28?: string }
  | { id: number; kind: "find"; pending: boolean; error?: string; r31: string; r32?: ClipSelection }
  | { id: number; kind: "player"; pending: boolean; error?: string; r35: string; r36?: PlaybackAction | null };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let turnSeq = 0;

export function SessionView({ sessionInit, onExit }: { sessionInit: Session; onExit: () => void }) {
  const [session, setSession] = useState(sessionInit); // r9
  const [detail, setDetail] = useState<VideoDetail>({}); // r1 + r7
  const [turns, setTurns] = useState<Turn[]>([]);
  const [activeMode, setActiveMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [typed, setTyped] = useState("");
  const [typedMode, setTypedMode] = useState<Mode>("ask");
  const [clip, setClip] = useState<Clip | null>(null); // r33
  const [playback, setPlayback] = useState<PlaybackAction | null>(null); // r36
  const [autoEvery, setAutoEvery] = useState(0);
  const [rate, setRateState] = useState(getRate());
  const [showIndex, setShowIndex] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const camRef = useRef<WebcamHandle>(null);
  const recorder = useRecorder();
  const lastEntryId = useRef<string | null>(null);

  useEffect(() => {
    api.getVideo(session.videoId).then(setDetail);
  }, [session.videoId]);

  const say = useCallback((text: string) => {
    setAnnounce(text);
    return speak(text);
  }, []);

  const update = (id: number, patch: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? ({ ...t, ...patch } as Turn) : t)));
  const push = (t: Turn) => setTurns((ts) => [t, ...ts]);

  // stop the clip at its end (part of tool_5 execute)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip) return;
    const onTime = () => {
      if (v.currentTime >= clip.end) {
        v.pause();
        setPlayback("pause");
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [clip]);

  // ---------------- dispatch a transcribed instruction to its process ----------------
  const dispatch = useCallback(
    async (mode: Mode, text: string) => {
      const id = ++turnSeq;
      if (!text.trim()) {
        say("I didn't catch that. Please try again.");
        return;
      }
      setBusy(true);
      try {
        if (mode === "ask") {
          // P3: r15 → model_4 assign → tool_6 match → tool_1 compose → model_4 generate → tool_4 → tool_6 compose
          push({ id, kind: "ask", pending: true, r15: text });
          setAnnounce("Thinking…");
          const r = await api.ask(session.id, text);
          lastEntryId.current = r.entry.id;
          setSession(r.session);
          update(id, { pending: false, r16: r.r16, r17: r.r17, r18: r.r18, entry: r.entry });
          await say(r.r19);
        } else if (mode === "refine") {
          // P4: r22 → model_4 assign → model_4 modify → tool_4 → tool_6 compose (loop)
          const entryId = lastEntryId.current;
          if (!entryId) {
            say("There is no answer to refine yet. Ask a question first.");
            return;
          }
          push({ id, kind: "refine", pending: true, r22: text, entryId });
          setAnnounce("Reworking the answer…");
          const r = await api.refine(session.id, entryId, text);
          setSession(r.session);
          update(id, { pending: false, r23: r.r23, text: r.r19 });
          setTurns((ts) => ts.map((t) => (t.kind === "ask" && t.entry?.id === entryId ? { ...t, entry: r.entry } : t)));
          await say(r.r19);
        } else if (mode === "history") {
          // P5: r26 → tool_6 match → model_4 generate → tool_4
          push({ id, kind: "history", pending: true, r26: text });
          setAnnounce("Looking back through the session…");
          const r = await api.history(session.id, text);
          update(id, { pending: false, r27: r.r27, r28: r.r28 });
          await say(r.r28);
        } else if (mode === "find") {
          // P6: r31 → model_4 match → tool_5 execute
          push({ id, kind: "find", pending: true, r31: text });
          setAnnounce("Finding that part of the video…");
          const r = await api.locate(session.id, text);
          update(id, { pending: false, r32: r.r32 });
          await say(`${r.r32.reason} Playing from ${fmt(r.r32.start)} to ${fmt(r.r32.end)}.`);
          if (videoRef.current) {
            setClip(playClip(videoRef.current, r.r32));
            setPlayback("play");
          }
        } else if (mode === "player") {
          // P7: r35 → tool_5 execute → r36
          const r36 = parsePlaybackCommand(text);
          push({ id, kind: "player", pending: false, r35: text, r36 });
          if (!r36) {
            say("Say play, pause, replay, slower, faster, back, forward, or stop.");
          } else if (videoRef.current) {
            applyAction(videoRef.current, clip, r36);
            setPlayback(r36);
            setAnnounce(`Player: ${r36.replace("_", " ")}`);
            if (r36 === "stop") setClip(null);
          }
        }
      } catch (e) {
        update(id, { pending: false, error: (e as Error).message });
        say(`Sorry, something went wrong: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [session.id, clip, say],
  );

  // ---------------- push-to-talk: human specify → tool_3 translate ----------------
  const toggleVoice = useCallback(
    async (mode: Mode) => {
      if (recorder.recording) {
        const m = activeMode ?? mode;
        setActiveMode(null);
        const audio = await recorder.stop();
        setAnnounce("Transcribing…");
        try {
          const { text } = await api.transcribe(audio);
          await dispatch(m, text);
        } catch (e) {
          say(`Transcription failed: ${(e as Error).message}`);
        }
        return;
      }
      if (busy) return;
      stopSpeaking();
      if (mode === "player" || mode === "find") videoRef.current?.pause();
      try {
        await recorder.start();
        setActiveMode(mode);
        setAnnounce(`Listening (${MODES.find((m) => m.mode === mode)!.label}). Press again to finish.`);
      } catch (e) {
        say(`Microphone unavailable: ${(e as Error).message}`);
      }
    },
    [recorder, activeMode, busy, dispatch, say],
  );

  // ---------------- Process 2: check-in ----------------
  const checkin = useCallback(
    async (file?: Blob) => {
      if (busy) return;
      const snap = file ?? (await camRef.current?.capture());
      if (!snap) {
        say("No camera image available. Turn on the camera or upload a photo.");
        return;
      }
      const id = ++turnSeq;
      push({ id, kind: "checkin", pending: true, snapshotUrl: URL.createObjectURL(snap) });
      setBusy(true);
      setAnnounce("Looking at your workspace…");
      try {
        const r = await api.checkin(session.id, snap);
        setSession(r.session);
        update(id, { pending: false, r10: r.r10, r11: r.r11, r12: r.r12 });
        await say(r.r12);
      } catch (e) {
        update(id, { pending: false, error: (e as Error).message });
        say(`Check-in failed: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, session.id, say],
  );

  // optional periodic check-in
  const checkinRef = useRef(checkin);
  checkinRef.current = checkin;
  useEffect(() => {
    if (!autoEvery) return;
    const t = setInterval(() => checkinRef.current(), autoEvery * 1000);
    return () => clearInterval(t);
  }, [autoEvery]);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const m = MODES.find((x) => x.key === e.key.toLowerCase());
      if (m) {
        e.preventDefault();
        toggleVoice(m.mode);
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        checkin();
      } else if (e.key === "Escape") stopSpeaking();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleVoice, checkin]);

  const r7 = detail.index;
  const current = session.currentSegment != null ? r7?.segments[session.currentSegment] : undefined;

  return (
    <div className="session">
      <header className="topbar">
        <button className="link" onClick={onExit}>← Videos</button>
        <h1>{detail.asset?.title ?? "…"}</h1>
        <label className="small">
          Speech rate
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.1}
            value={rate}
            onChange={(e) => {
              setRate(+e.target.value);
              setRateState(+e.target.value);
            }}
          />
          {rate.toFixed(1)}×
        </label>
      </header>
      <div className="sr-status" role="status" aria-live="polite">{announce}</div>

      <div className="columns">
        <section className="left">
          {/* r1 / r33 — the video and the clip being played */}
          <div className="card">
            <h2>Video <span className="rid">r1 · r33</span></h2>
            {detail.asset && <video ref={videoRef} src={detail.asset.url} controls className="player" onPlay={() => setPlayback("play")} onPause={() => setPlayback("pause")} />}
            <div className="clipbar">
              {clip ? (
                <span>
                  Clip {fmt(clip.start)}–{fmt(clip.end)}: {clip.reason}
                </span>
              ) : (
                <span className="muted">No clip selected — use “Find in video”.</span>
              )}
              <span className="badge" title="r36 playback state">{playback ?? "idle"}</span>
            </div>
          </div>

          {/* r8 → P2 */}
          <div className="card">
            <h2>Your workspace <span className="rid">r8 · P2</span></h2>
            <Webcam ref={camRef} />
            <div className="row">
              <button onClick={() => checkin()} disabled={busy} aria-keyshortcuts="c">
                Check my progress <kbd>C</kbd>
              </button>
              <label className="filebtn">
                or upload a photo
                <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && checkin(e.target.files[0])} />
              </label>
              <label className="small">
                Auto check-in
                <select value={autoEvery} onChange={(e) => setAutoEvery(+e.target.value)}>
                  <option value={0}>off</option>
                  <option value={30}>every 30 s</option>
                  <option value={60}>every minute</option>
                  <option value={120}>every 2 minutes</option>
                </select>
              </label>
            </div>
            <p className="small muted">
              Position in video <span className="rid">r9</span>: {current ? `segment ${current.index} (${fmt(current.start)}–${fmt(current.end)})` : "unknown"} · {session.progress.length} check-ins · {session.dialogue.length} questions
            </p>
          </div>

          {/* r7 */}
          <div className="card">
            <h2>
              Video index <span className="rid">r7</span>{" "}
              <button className="link small" onClick={() => setShowIndex((s) => !s)} aria-expanded={showIndex}>
                {showIndex ? "hide" : `show ${r7?.segments.length ?? 0} segments`}
              </button>
            </h2>
            {showIndex && r7 && (
              <ol className="index">
                {r7.segments.map((s) => {
                  const frame = detail.artifacts?.r4?.[s.index];
                  return (
                    <li key={s.index} className={s.index === session.currentSegment ? "current" : ""}>
                      {frame && <img src={frame.url} alt="" />}
                      <div>
                        <button
                          className="link"
                          onClick={() => {
                            if (videoRef.current) setClip(playClip(videoRef.current, { start: s.start, end: s.end, reason: `Segment ${s.index}` }));
                          }}
                        >
                          {fmt(s.start)}–{fmt(s.end)}
                        </button>
                        <div className="small">{s.visual}</div>
                        {(s.speech || s.subtitles) && <div className="small muted">“{s.speech || s.subtitles}”</div>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>

        <section className="right">
          <div className="card">
            <h2>Talk to the assistant</h2>
            <p className="small muted">Press a button or its key to start speaking, press again to finish. Esc stops speech.</p>
            <div className="modes">
              {MODES.map((m) => (
                <button
                  key={m.mode}
                  className={`mode ${activeMode === m.mode ? "recording" : ""}`}
                  onClick={() => toggleVoice(m.mode)}
                  disabled={(busy && !recorder.recording) || (recorder.recording && activeMode !== m.mode) || (m.mode === "refine" && !lastEntryId.current)}
                  aria-pressed={activeMode === m.mode}
                  aria-keyshortcuts={m.key}
                  title={m.hint}
                >
                  <span className="mode-label">{activeMode === m.mode ? "● Listening…" : m.label}</span>
                  <kbd>{m.key.toUpperCase()}</kbd>
                  <span className="mode-hint">{m.hint}</span>
                </button>
              ))}
            </div>
            <form
              className="typed"
              onSubmit={(e) => {
                e.preventDefault();
                const t = typed;
                setTyped("");
                dispatch(typedMode, t);
              }}
            >
              <select value={typedMode} onChange={(e) => setTypedMode(e.target.value as Mode)} aria-label="Mode for typed input">
                {MODES.map((m) => (
                  <option key={m.mode} value={m.mode}>{m.label}</option>
                ))}
              </select>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…or type instead of speaking" aria-label="Typed instruction" />
              <button disabled={busy || !typed.trim()}>Send</button>
            </form>
          </div>

          <ol className="turns" aria-label="Conversation, newest first">
            {turns.map((t) => (
              <TurnCard key={t.id} t={t} onReplay={(s) => say(s)} />
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function Rep({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="rep">
      <div className="rep-label">
        {label} <span className="rid">{id}</span>
      </div>
      <div>{children}</div>
    </div>
  );
}

function Spoken({ text, onReplay, id }: { text: string; onReplay: (s: string) => void; id: string }) {
  return (
    <div className="spoken">
      <span>{text}</span>
      <button className="link small" onClick={() => onReplay(text)} aria-label={`Speak again (${id})`} title={`tool_4 → ${id}`}>
        🔊
      </button>
    </div>
  );
}

function TurnCard({ t, onReplay }: { t: Turn; onReplay: (s: string) => void }) {
  return (
    <li className={`turn ${t.kind}`}>
      {t.kind === "checkin" && (
        <>
          <h3>Progress check-in <span className="rid">P2</span></h3>
          <div className="checkin">
            {t.snapshotUrl && <img src={t.snapshotUrl} alt="Your workspace snapshot" />}
            <div>
              {t.r10 && <Rep id="r10" label="What I see">{t.r10}</Rep>}
              {t.r11 && (
                <Rep id="r11" label="Evaluation">
                  <span className={`status ${t.r11.status}`}>{t.r11.status.replace("_", " ")}</span> segment {t.r11.segmentIndex} — {t.r11.matches}
                  {t.r11.issues.length > 0 && (
                    <ul className="issues">
                      {t.r11.issues.map((i) => (
                        <li key={i}>{i}</li>
                      ))}
                    </ul>
                  )}
                </Rep>
              )}
              {t.r12 && <Rep id="r12 → r13" label="Feedback"><Spoken text={t.r12} onReplay={onReplay} id="r13" /></Rep>}
            </div>
          </div>
        </>
      )}
      {t.kind === "ask" && (
        <>
          <h3>Question <span className="rid">P3</span></h3>
          <Rep id="r15" label="You asked">{t.r15}</Rep>
          {t.r16 && <Rep id="r16" label="Type"><span className="badge">{t.r16.replace("_", " ")}</span></Rep>}
          {t.r17 && t.r18 && (
            <details>
              <summary className="small">Context used (r17) and prompt (r18)</summary>
              <div className="small muted">Segments: {t.r17.segments.map((s) => s.index).join(", ") || "none"}{t.r17.latestScene ? " · latest snapshot" : ""}</div>
              <pre>{t.r18}</pre>
            </details>
          )}
          {t.entry && (
            <Rep id="r19 → r20" label="Answer">
              {t.entry.versions.length > 1 ? (
                <ol className="versions">
                  {t.entry.versions.map((v, i) => (
                    <li key={i} className={i === t.entry!.versions.length - 1 ? "latest" : "old"}>
                      <span className="small muted">v{i + 1}{v.refinement ? ` (${v.refinement})` : ""}: </span>
                      <Spoken text={v.text} onReplay={onReplay} id={`r19_${i + 1}`} />
                    </li>
                  ))}
                </ol>
              ) : (
                <Spoken text={t.entry.versions[0].text} onReplay={onReplay} id="r20" />
              )}
            </Rep>
          )}
        </>
      )}
      {t.kind === "refine" && (
        <>
          <h3>Refine answer <span className="rid">P4</span></h3>
          <Rep id="r22" label="You said">{t.r22}</Rep>
          {t.r23 && <Rep id="r23" label="Change"><span className="badge">{t.r23.replace("_", " ")}</span></Rep>}
          {t.text && <Rep id="r19_2 → r24" label="New answer"><Spoken text={t.text} onReplay={onReplay} id="r24" /></Rep>}
        </>
      )}
      {t.kind === "history" && (
        <>
          <h3>Session history <span className="rid">P5</span></h3>
          <Rep id="r26" label="You asked">{t.r26}</Rep>
          {t.r27 && (
            <details>
              <summary className="small">{t.r27.entries.length} matching log entries (r27)</summary>
              <ul className="small">{t.r27.entries.map((e, i) => <li key={i}>[{new Date(e.at).toLocaleTimeString()}] {e.text}</li>)}</ul>
            </details>
          )}
          {t.r28 && <Rep id="r28 → r29" label="Answer"><Spoken text={t.r28} onReplay={onReplay} id="r29" /></Rep>}
        </>
      )}
      {t.kind === "find" && (
        <>
          <h3>Find in video <span className="rid">P6</span></h3>
          <Rep id="r31" label="You asked">{t.r31}</Rep>
          {t.r32 && (
            <Rep id="r32" label="Selected clip">
              {fmt(t.r32.start)}–{fmt(t.r32.end)} (segments {t.r32.segmentIndices.join(", ")}): {t.r32.reason}
            </Rep>
          )}
        </>
      )}
      {t.kind === "player" && (
        <>
          <h3>Player <span className="rid">P7</span></h3>
          <Rep id="r35" label="You said">{t.r35}</Rep>
          <Rep id="r36" label="Action">{t.r36 ? <span className="badge">{t.r36.replace("_", " ")}</span> : <span className="muted">not recognised</span>}</Rep>
        </>
      )}
      {t.pending && <div className="pending" aria-hidden>working…</div>}
      {t.error && <div className="error" role="alert">{t.error}</div>}
    </li>
  );
}
