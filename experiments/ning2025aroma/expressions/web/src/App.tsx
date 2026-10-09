import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClipSelection, IngestStatus, ObserveResult, PlaybackState, RecipeKnowledge, SessionMemory } from '../../shared/types';
import { executePlayback, parsePlaybackInstruction } from '../../shared/playback';
import { api } from './api';
import { speak, setMuted } from './speech';
import { IngestPanel } from './components/IngestPanel';
import { CameraPanel } from './components/CameraPanel';
import { ClipPlayer, type ClipPlayerHandle } from './components/ClipPlayer';
import { VoiceBar, type VoiceMode } from './components/VoiceBar';
import { Conversation, MemoryPanel, RecipeTimeline, type Turn } from './components/Panels';

let turnId = 0;

export function App() {
  const [recipes, setRecipes] = useState<{ recipeId: string; title: string; stage: string }[]>([]);
  const [recipeId, setRecipeId] = useState<string | null>(() => new URLSearchParams(location.search).get('recipe'));
  const [knowledge, setKnowledge] = useState<RecipeKnowledge | null>(null);
  const [memory, setMemory] = useState<SessionMemory | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [clip, setClip] = useState<ClipSelection | null>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null);
  const [currentSegment, setCurrentSegment] = useState<number | null>(null);
  const [muted, setMutedState] = useState(false);
  const player = useRef<ClipPlayerHandle>(null);

  useEffect(() => { api.listRecipes().then(setRecipes).catch(() => {}); }, [recipeId, knowledge]);

  useEffect(() => {
    const url = new URL(location.href);
    if (recipeId) url.searchParams.set('recipe', recipeId); else url.searchParams.delete('recipe');
    history.replaceState(null, '', url);
    setKnowledge(null); setMemory(null); setTurns([]); setClip(null); setCurrentSegment(null);
  }, [recipeId]);

  const onReady = useCallback((s: IngestStatus) => {
    if (!s.knowledge) return;
    setKnowledge(s.knowledge);
    api.createSession(s.recipeId).then(setMemory); // session_memory_1
  }, []);

  const newSession = () => knowledge && api.createSession(knowledge.recipeId).then((m) => { setMemory(m); setTurns([]); setCurrentSegment(null); });

  const patch = (id: number, p: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? ({ ...t, ...p } as Turn) : t)));

  const onObserve = useCallback((r: ObserveResult) => {
    setMemory(r.memory);
    if (r.alignment.matched_segment_id != null) setCurrentSegment(r.alignment.matched_segment_id);
    if (r.alert) setTurns((ts) => [...ts, { id: ++turnId, kind: 'alert', input: r.alert!, pending: false }]);
  }, []);

  const lastAsk = [...turns].reverse().find((t): t is Extract<Turn, { kind: 'ask' }> => t.kind === 'ask' && !!t.result);

  async function submit(mode: VoiceMode, text: string) {
    if (!knowledge || !memory) return;
    const sid = memory.sessionId;
    const id = ++turnId;
    try {
      if (mode === 'ask') {
        // process 3
        setTurns((ts) => [...ts, { id, kind: 'ask', input: text, pending: true, versions: [] }]);
        const r = await api.ask(sid, text);
        patch(id, { pending: false, result: r, versions: [{ text: r.answer }] });
        setMemory(r.memory);
        speak(r.answer); // tool_4 translate → spoken_answer_1
      } else if (mode === 'followup') {
        // process 4: modifies the latest answer; loops back to (answer, session_memory_3)
        if (!lastAsk) return;
        const current = lastAsk.versions[lastAsk.versions.length - 1].text;
        patch(lastAsk.id, { followupPending: true });
        try {
          const r = await api.followup(sid, text, current);
          setTurns((ts) => ts.map((t) => t.id === lastAsk.id && t.kind === 'ask'
            ? { ...t, followupPending: false, versions: [...t.versions, { text: r.answer, followup: text, event: r.followup_event }] }
            : t));
          setMemory(r.memory);
          speak(r.answer); // tool_4 translate → followup_audio_1
        } catch (e) {
          patch(lastAsk.id, { followupPending: false, error: (e as Error).message });
        }
      } else if (mode === 'memory') {
        // process 5
        setTurns((ts) => [...ts, { id, kind: 'memory', input: text, pending: true }]);
        const r = await api.memory(sid, text);
        patch(id, { pending: false, result: r });
        speak(r.memory_answer); // tool_4 translate → memory_answer_audio_1
      } else if (mode === 'clip') {
        // process 6
        setTurns((ts) => [...ts, { id, kind: 'clip', input: text, pending: true }]);
        const r = await api.clip(knowledge.recipeId, text);
        patch(id, { pending: false, result: r });
        setClip(r.clip_selection); // tool_5 execute happens in ClipPlayer
      } else if (mode === 'playback') {
        // process 7: tool_5 execute
        const action = parsePlaybackInstruction(text);
        if (!action || !player.current) {
          setTurns((ts) => [...ts, { id, kind: 'playback', input: text, pending: false, error: 'Playback command not understood (try pause, play, replay, slower, faster, back 5 seconds).' }]);
          return;
        }
        const state = executePlayback(action, player.current);
        setPlaybackState(state);
        setTurns((ts) => [...ts, { id, kind: 'playback', input: text, pending: false, action: action.type.replace('_', ' '), state }]);
      }
    } catch (e) {
      patch(id, { pending: false, error: (e as Error).message });
    }
  }

  const enabled: Record<VoiceMode, boolean> = {
    ask: !!memory,
    followup: !!memory && !!lastAsk,
    memory: !!memory,
    clip: !!knowledge,
    playback: !!clip,
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">· cooking assistant</span></h1>
        <div className="row">
          <select value={recipeId ?? ''} onChange={(e) => setRecipeId(e.target.value || null)}>
            <option value="">+ New recipe video</option>
            {recipes.map((r) => <option key={r.recipeId} value={r.recipeId}>{r.title}{r.stage !== 'ready' ? ` (${r.stage})` : ''}</option>)}
          </select>
          {memory && <button onClick={newSession}>New cooking session</button>}
          <button onClick={() => { setMuted(!muted); setMutedState(!muted); }}>{muted ? '🔇 Voice off' : '🔊 Voice on'}</button>
        </div>
      </header>

      {!knowledge ? (
        <IngestPanel recipeId={recipeId} onCreated={setRecipeId} onReady={onReady} />
      ) : (
        <main className="cook">
          <div className="col left">
            <section className="card">
              <h3>{knowledge.title} <span className="tag">video_recipe_1</span></h3>
              <ClipPlayer ref={player} videoUrl={knowledge.videoUrl} duration={knowledge.duration} clip={clip} state={playbackState} onState={setPlaybackState} />
            </section>
            <RecipeTimeline knowledge={knowledge} currentSegment={currentSegment} clipSegment={clip?.segment_id ?? null} />
          </div>
          <div className="col mid">
            {memory && <CameraPanel sessionId={memory.sessionId} knowledge={knowledge} onResult={onObserve} />}
            <MemoryPanel memory={memory} />
          </div>
          <div className="col right">
            <Conversation turns={turns} onSpeak={(t) => speak(t)} />
            <VoiceBar enabled={enabled} onSubmit={submit} />
          </div>
        </main>
      )}
    </div>
  );
}
