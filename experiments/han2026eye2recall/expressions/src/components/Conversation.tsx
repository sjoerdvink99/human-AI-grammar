// Process 2 (talk about photo_1 + heatmap_1, looping on dialogue_1) and
// Process 3 (closing_1 → closing_audio_1 → next_photo_1).
import { useEffect, useRef, useState } from 'react';
import type { GenerateResponse, Photo, PromptRecord, Roi, Turn } from '../types';
import { generate } from '../api';
import { recognitionAvailable, speak, startRecording, stopSpeaking, type Recording } from '../speech';
import { composeDialogue, userTurnCount } from '../dialogue';

type Status =
  | { kind: 'thinking'; label: string }
  | { kind: 'speaking' }
  | { kind: 'listening' }
  | { kind: 'transcribing' }
  | { kind: 'your-turn' }
  | { kind: 'error'; message: string; retry: () => void }
  | { kind: 'closed' };

interface Props {
  photo: Photo;
  heatmap: string;
  rois: Roi[];
  maxTurns: number;
  onClosed: (dialogue: Turn[]) => void; // → tool_2 select next_photo_1
}

export function Conversation({ photo, heatmap, rois, maxTurns, onClosed }: Props) {
  const [view, setView] = useState<'heatmap' | 'photo'>('heatmap');
  const [showRois, setShowRois] = useState(true);
  // dialogue_1: the transcript. Assistant turns are added as they are spoken.
  const [dialogue, setDialogue] = useState<Turn[]>([]);
  const dialogueRef = useRef<Turn[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'thinking', label: 'Looking at where you looked…' });
  const [lastPrompt, setLastPrompt] = useState<PromptRecord | null>(null);
  const [interim, setInterim] = useState('');
  const [typed, setTyped] = useState('');
  const [recordings, setRecordings] = useState<Record<number, string>>({}); // turn index → user_speech audio URL
  const recorder = useRef<{ stop: () => Promise<Recording> } | null>(null);
  const started = useRef(false);
  const transcriptRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
  }, [dialogue, interim]);
  const closing = useRef(false);

  const updateDialogue = (d: Turn[]) => {
    dialogueRef.current = d;
    setDialogue(d);
  };

  async function run(kind: PromptRecord['kind'], label: string): Promise<GenerateResponse> {
    setStatus({ kind: 'thinking', label });
    const res = await generate({
      kind,
      photo: photo.dataUrl,
      heatmap: kind === 'closing' ? undefined : heatmap,
      dialogue: kind === 'followup' || kind === 'closing' ? dialogueRef.current : undefined,
    });
    setLastPrompt(res.prompt);
    return res;
  }

  /** model_1 output → dialogue display, then model_2 translate → spoken audio. */
  async function say(turn: Turn) {
    updateDialogue(composeDialogue(dialogueRef.current, turn));
    setStatus({ kind: 'speaking' });
    await speak(turn.text);
  }

  function fail(e: unknown, retry: () => void) {
    setStatus({ kind: 'error', message: (e as Error).message, retry });
  }

  // Process 2 opening: summary_prompt → summary → summary_audio, question_prompt → question → question_audio.
  async function opening() {
    try {
      // The question prompt is built from photo_1 + heatmap_1 only, so both calls can start together.
      const summaryP = run('summary', 'Thinking about what caught your eye…');
      const questionP = generate({ kind: 'question', photo: photo.dataUrl, heatmap });
      const summary = await summaryP;
      await say({ speaker: 'assistant', kind: 'summary', text: summary.text });
      setStatus({ kind: 'thinking', label: 'Preparing a question…' });
      const question = await questionP;
      setLastPrompt(question.prompt);
      await say({ speaker: 'assistant', kind: 'question', text: question.text });
      setStatus({ kind: 'your-turn' });
    } catch (e) {
      updateDialogue([]);
      fail(e, opening);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    opening();
    return () => stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // human generate → user_speech_n ; model_3 translate → user_text_n
  async function toggleRecording() {
    if (recorder.current) {
      const rec = recorder.current;
      recorder.current = null;
      setStatus({ kind: 'transcribing' });
      const { audio, transcript } = await rec.stop();
      setInterim('');
      if (!transcript) {
        setStatus({ kind: 'your-turn' });
        setTyped('');
        alert('I did not catch that. Try again, or type your answer.');
        return;
      }
      await answer(transcript, audio);
      return;
    }
    try {
      stopSpeaking();
      recorder.current = await startRecording(setInterim);
      setStatus({ kind: 'listening' });
    } catch (e) {
      fail(e, () => setStatus({ kind: 'your-turn' }));
    }
  }

  // tool_2 compose → dialogue_1, then either loop (followup) or close (process 3).
  async function answer(userText: string, audio: Blob | null) {
    const d = composeDialogue(dialogueRef.current, { speaker: 'user', kind: 'answer', text: userText });
    if (audio) setRecordings((r) => ({ ...r, [d.length - 1]: URL.createObjectURL(audio) }));
    updateDialogue(d);
    setTyped('');
    if (userTurnCount(d) >= maxTurns) return close();
    await followup();
  }

  // followup_prompt → reply → reply_audio
  async function followup() {
    try {
      const reply = await run('followup', 'Thinking about what you said…');
      await say({ speaker: 'assistant', kind: 'reply', text: reply.text });
      setStatus({ kind: 'your-turn' });
    } catch (e) {
      fail(e, followup);
    }
  }

  // Process 3: closing_prompt → closing → closing_audio → (select next photo)
  async function close() {
    if (closing.current) return;
    closing.current = true;
    if (recorder.current) {
      await recorder.current.stop();
      recorder.current = null;
    }
    stopSpeaking();
    try {
      const res = await run('closing', 'Wrapping up…');
      await say({ speaker: 'assistant', kind: 'closing', text: res.text });
      setStatus({ kind: 'closed' });
      onClosed(dialogueRef.current);
    } catch (e) {
      closing.current = false;
      fail(e, close);
    }
  }

  const busy = status.kind === 'thinking' || status.kind === 'transcribing' || status.kind === 'speaking';
  const canAnswer = status.kind === 'your-turn' || status.kind === 'listening';

  return (
    <div className="conversation">
      <div className="stage">
        <div className="photo-wrap" style={{ width: `min(100%, calc((100vh - 140px) * ${photo.width / photo.height}))` }}>
          <img src={view === 'heatmap' ? heatmap : photo.dataUrl} alt={photo.name} />
          {showRois &&
            rois.map((r) => (
              <div
                key={r.id}
                className="roi"
                style={{
                  left: `${r.box.x0 * 100}%`,
                  top: `${r.box.y0 * 100}%`,
                  width: `${(r.box.x1 - r.box.x0) * 100}%`,
                  height: `${(r.box.y1 - r.box.y0) * 100}%`,
                }}
                title={`Region ${r.id}: ${(r.dwellMs / 1000).toFixed(1)} s, ${Math.round(r.share * 100)}% of looking time`}
              >
                <span>
                  {r.id} · {Math.round(r.share * 100)}%
                </span>
              </div>
            ))}
        </div>
        <div className="stage-controls">
          <div className="segmented small">
            <button className={view === 'heatmap' ? 'on' : ''} onClick={() => setView('heatmap')}>
              Where you looked
            </button>
            <button className={view === 'photo' ? 'on' : ''} onClick={() => setView('photo')}>
              Photo
            </button>
          </div>
          <label>
            <input type="checkbox" checked={showRois} onChange={(e) => setShowRois(e.target.checked)} /> Regions ({rois.length})
          </label>
        </div>
      </div>

      <aside className="chat">
        <div className="transcript" ref={transcriptRef}>
          {dialogue.map((t, i) => (
            <div key={i} className={`bubble ${t.speaker}`}>
              <div className="meta">
                {t.speaker === 'assistant' ? t.kind : 'you'}
                {t.speaker === 'assistant' && (
                  <button className="link" title="Say it again" onClick={() => speak(t.text)}>
                    ▶ replay
                  </button>
                )}
                {recordings[i] && <audio src={recordings[i]} controls />}
              </div>
              {t.text}
            </div>
          ))}
          {status.kind === 'listening' && interim && <div className="bubble user interim">{interim}</div>}
        </div>

        <div className="status">
          {status.kind === 'thinking' && <span className="spinner">{status.label}</span>}
          {status.kind === 'speaking' && <span>Speaking… </span>}
          {status.kind === 'listening' && <span className="live">Listening — click the microphone again when you’re done</span>}
          {status.kind === 'transcribing' && <span className="spinner">Transcribing…</span>}
          {status.kind === 'your-turn' && <span>Your turn ({userTurnCount(dialogue)}/{maxTurns} answers)</span>}
          {status.kind === 'closed' && <span>Moving on to the next photo…</span>}
          {status.kind === 'error' && (
            <span className="warn">
              {status.message} <button onClick={status.retry}>Retry</button>
            </span>
          )}
        </div>

        <div className="answer">
          {recognitionAvailable && (
            <button
              className={`mic ${status.kind === 'listening' ? 'on' : ''}`}
              disabled={!canAnswer}
              onClick={toggleRecording}
              title={status.kind === 'listening' ? 'Stop and send' : 'Speak your answer'}
            >
              {status.kind === 'listening' ? '■' : '🎤'}
            </button>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim() && canAnswer && status.kind !== 'listening') {
                stopSpeaking();
                answer(typed.trim(), null);
              }
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={recognitionAvailable ? '…or type your answer' : 'Type your answer'}
              disabled={!canAnswer || status.kind === 'listening'}
            />
          </form>
        </div>

        <div className="chat-footer">
          <button disabled={busy || status.kind === 'closed' || dialogue.length < 2} onClick={close}>
            Finish this photo →
          </button>
          {lastPrompt && (
            <details>
              <summary>Last instruction record ({lastPrompt.kind})</summary>
              <pre>{JSON.stringify(lastPrompt, null, 2)}</pre>
            </details>
          )}
        </div>
      </aside>
    </div>
  );
}
