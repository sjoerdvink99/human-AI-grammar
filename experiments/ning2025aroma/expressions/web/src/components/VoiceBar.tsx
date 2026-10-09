// human specify (audio) for processes 3–7, with tool_3 translate (speech → text) and a typed fallback.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { decodeTo16kMono } from '../media/audio';
import { useRecorder } from '../media/recorder';
import { stopSpeaking } from '../speech';

export type VoiceMode = 'ask' | 'followup' | 'memory' | 'clip' | 'playback';

export const MODES: { mode: VoiceMode; key: string; label: string; hint: string; process: string }[] = [
  { mode: 'ask', key: '1', label: 'Ask', hint: 'What do I do next?', process: 'process 3' },
  { mode: 'followup', key: '2', label: 'Follow up', hint: 'Can you say that more simply?', process: 'process 4' },
  { mode: 'memory', key: '3', label: 'My session', hint: 'Did I already add the salt?', process: 'process 5' },
  { mode: 'clip', key: '4', label: 'Show me', hint: 'Show me how to fold the dough', process: 'process 6' },
  { mode: 'playback', key: '5', label: 'Playback', hint: 'pause / play / replay / slower / back 5 seconds', process: 'process 7' },
];

export function VoiceBar({ enabled, onSubmit }: {
  enabled: Record<VoiceMode, boolean>;
  onSubmit: (mode: VoiceMode, text: string) => void;
}) {
  const { recording, start, stop } = useRecorder();
  const [mode, setMode] = useState<VoiceMode>('ask');
  const [phase, setPhase] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const activeMode = useRef<VoiceMode>('ask');

  async function toggle(m: VoiceMode) {
    if (!enabled[m]) return;
    setError(null);
    if (recording) {
      // finish the utterance → tool_3 translate
      setPhase('transcribing');
      try {
        const blob = await stop();
        const pcm = await decodeTo16kMono(blob);
        const { text } = await api.transcribe(pcm);
        if (!text.trim()) setError('Did not catch that — try again or type.');
        else onSubmit(activeMode.current, text.trim());
      } catch (e) {
        setError((e as Error).message);
      }
      setPhase('idle');
      return;
    }
    setMode(m);
    activeMode.current = m;
    stopSpeaking();
    try {
      await start();
      setPhase('listening');
    } catch (e) {
      setError(`Microphone unavailable: ${(e as Error).message}`);
    }
  }

  // keyboard: 1–5 start/stop push-to-talk in that mode, Space stops
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const m = MODES.find((x) => x.key === e.key);
      if (m) { e.preventDefault(); toggle(recording ? activeMode.current : m.mode); }
      else if (e.key === ' ' && recording) { e.preventDefault(); toggle(activeMode.current); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const current = MODES.find((m) => m.mode === mode)!;

  return (
    <div className="voicebar">
      <div className="modes">
        {MODES.map((m) => (
          <button
            key={m.mode}
            className={`mode ${mode === m.mode ? 'selected' : ''} ${recording && activeMode.current === m.mode ? 'recording' : ''}`}
            disabled={!enabled[m.mode] || (recording && activeMode.current !== m.mode) || phase === 'transcribing'}
            onClick={() => toggle(m.mode)}
            title={`${m.process} — press ${m.key}`}
          >
            <span className="kbd">{m.key}</span> 🎙 {m.label}
          </button>
        ))}
      </div>
      <div className="row">
        <span className="small muted phase">
          {phase === 'listening' ? `● Listening (${current.label}) — press ${current.key} or Space to finish` : phase === 'transcribing' ? 'Transcribing…' : `Press a mode (or its number key) and speak, e.g. “${current.hint}”`}
        </span>
      </div>
      <form
        className="row typed"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim() && enabled[mode]) { onSubmit(mode, typed.trim()); setTyped(''); }
        }}
      >
        <select value={mode} onChange={(e) => setMode(e.target.value as VoiceMode)}>
          {MODES.map((m) => <option key={m.mode} value={m.mode} disabled={!enabled[m.mode]}>{m.label}</option>)}
        </select>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`or type: ${current.hint}`} />
        <button type="submit" disabled={!typed.trim() || !enabled[mode]}>Send</button>
      </form>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
