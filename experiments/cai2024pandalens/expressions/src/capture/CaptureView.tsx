// Process 3 (passive capture of interesting moments) and process 4 (capture on command).
// Both end with photo + comment_invitation -> [human specify] -> voice_comment, which starts process 5.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type VoiceResult } from '../api.ts';
import { frameSignature, tool3ExtractSceneTransition, type FrameSignature } from '../../shared/sceneTransition.ts';
import type { AudioFeatures, Location, Profile, SenseResult } from '../../shared/types.ts';
import { AudioMeter } from './audioFeatures.ts';
import { GazeTracker } from './gaze.ts';
import { Model4Translate, speechSupported } from '../components/speech.ts';
import { VoiceInput } from '../components/VoiceInput.tsx';

export const SENSE_INTERVAL_MS = 20_000;
export const AUTO_COOLDOWN_MS = 60_000;
const INVITE_TIMEOUT_MS = 30_000;
const COMMAND_RE = /\b(take (a |the )?(photo|picture|shot)|capture( this| that)?|snap( it| this)?)\b/i;

interface Frame { base64: string; dataUrl: string }
interface Invite { trigger: 'auto' | 'manual'; photo: Frame; ambientAudio: AudioFeatures | null; location: Location | null; timestamp: number; reasons?: string[] }
interface SenseLogEntry { at: number; result?: SenseResult; error?: string; scene?: string }

export function CaptureView({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const [source, setSource] = useState<'camera' | 'file'>('camera');
  const [running, setRunning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [sensing, setSensing] = useState(false);
  const [log, setLog] = useState<SenseLogEntry[]>([]);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heard, setHeard] = useState('');
  const [gazeDot, setGazeDot] = useState<{ x: number; y: number } | null>(null);
  const [level, setLevel] = useState(0);
  const [location, setLocation] = useState<Location | null>(null);
  const [nextSenseAt, setNextSenseAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const videoRef = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);
  const meter = useRef<AudioMeter | null>(null);
  const gaze = useRef(new GazeTracker());
  const ambientStt = useRef<Model4Translate | null>(null);
  const speechLog = useRef<{ t: number; text: string }[]>([]);
  const prevSig = useRef<FrameSignature | null>(null);
  const cooldownUntil = useRef(0);
  const inviteRef = useRef<Invite | null>(null);
  const sensingRef = useRef(false);
  const locationRef = useRef<Location | null>(null);
  inviteRef.current = invite;
  locationRef.current = location;

  // ---- frame grabbing ----
  const grabFrame = useCallback((maxW: number): Frame | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const scale = Math.min(1, maxW / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    return { dataUrl, base64: dataUrl.split(',')[1] };
  }, []);

  const signature = useCallback((): FrameSignature | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 48;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(v, 0, 0, 64, 48);
    return frameSignature(ctx.getImageData(0, 0, 64, 48).data, 64, 48);
  }, []);

  // ---- tool_1 execute: take the photo and show the comment invitation ----
  const tool1ExecuteCapture = useCallback((trigger: 'auto' | 'manual', reasons?: string[]) => {
    if (inviteRef.current) return;
    const photo = grabFrame(1600);
    if (!photo) return;
    if (trigger === 'auto') cooldownUntil.current = Date.now() + AUTO_COOLDOWN_MS;
    setInvite({ trigger, photo, ambientAudio: meter.current?.summarize(10_000) ?? null, location: locationRef.current, timestamp: Date.now(), reasons });
  }, [grabFrame]);

  // ---- start / stop sensors ----
  const start = async (file?: File) => {
    setError(null);
    stop();
    const v = videoRef.current!;
    try {
      if (source === 'camera') {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: true });
        streams.current.push(s);
        v.srcObject = s;
        v.muted = true;
        meter.current = new AudioMeter(s);
      } else {
        if (!file) return;
        v.srcObject = null;
        v.src = URL.createObjectURL(file);
        v.loop = true;
        v.muted = true;
        try {
          const a = await navigator.mediaDevices.getUserMedia({ audio: true });
          streams.current.push(a);
          meter.current = new AudioMeter(a);
        } catch {
          setError('No microphone: ambient sound and speech are unavailable.');
        }
      }
      await v.play();
      setRunning(true);
    } catch (e) {
      setError(`Could not start the camera: ${e instanceof Error ? e.message : e}. Try "Video file" as the source.`);
    }
  };

  const stop = () => {
    streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streams.current = [];
    meter.current?.close();
    meter.current = null;
    void ambientStt.current?.stop();
    ambientStt.current = null;
    setRunning(false);
    setAuto(false);
  };
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // location_1
  useEffect(() => {
    if (!running || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => setLocation({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => setLocation(null),
      { enableHighAccuracy: true, maximumAge: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [running]);

  // mic level meter + clock
  useEffect(() => {
    const id = setInterval(() => {
      setLevel(meter.current?.level ?? 0);
      setNow(Date.now());
    }, 250);
    return () => clearInterval(id);
  }, []);

  // speech_1 + voice capture_command: listen while running and no invitation is open
  useEffect(() => {
    if (!running || invite || !speechSupported()) return;
    const stt = new Model4Translate((_f, interim, newFinal) => {
      if (newFinal) {
        speechLog.current.push({ t: Date.now(), text: newFinal });
        speechLog.current = speechLog.current.filter((s) => Date.now() - s.t < 60_000);
        setHeard(newFinal);
        if (COMMAND_RE.test(newFinal)) tool1ExecuteCapture('manual'); // process 4 by voice
      } else setHeard(interim);
    });
    stt.start();
    ambientStt.current = stt;
    return () => {
      void stt.stop();
      ambientStt.current = null;
    };
  }, [running, invite, tool1ExecuteCapture]);

  // capture_command from the keyboard (space)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.code === 'Space' && running && !['INPUT', 'TEXTAREA', 'BUTTON'].includes(tag)) {
        e.preventDefault();
        tool1ExecuteCapture('manual');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, tool1ExecuteCapture]);

  // ---- process 3: one sensing round ----
  const senseOnce = useCallback(async () => {
    if (sensingRef.current || inviteRef.current) return;
    const fpv = grabFrame(768);
    const sig = signature();
    if (!fpv || !sig) return;
    sensingRef.current = true;
    setSensing(true);
    const sceneTransition = tool3ExtractSceneTransition(prevSig.current, sig); // tool_3 extract
    prevSig.current = sig;
    const windowStart = Date.now() - SENSE_INTERVAL_MS;
    const transcript = speechLog.current.filter((s) => s.t >= windowStart).map((s) => s.text).join(' ');
    const ambientAudio = meter.current?.summarize(SENSE_INTERVAL_MS) ?? null;
    try {
      const result = await api.sense({
        fpv: fpv.base64,
        gaze: gaze.current.current(),
        ambientAudio,
        speech: transcript ? { transcript, meanRms: ambientAudio?.meanRms ?? 0 } : null,
        sceneTransition,
      });
      setLog((l) => [{ at: Date.now(), result }, ...l].slice(0, 12));
      const cooling = Date.now() < cooldownUntil.current;
      if (result.interest === 'interesting' && !cooling) tool1ExecuteCapture('auto', result.reasons);
    } catch (e) {
      setLog((l) => [{ at: Date.now(), error: e instanceof Error ? e.message : String(e), scene: sceneTransition }, ...l].slice(0, 12));
    } finally {
      sensingRef.current = false;
      setSensing(false);
    }
  }, [grabFrame, signature, tool1ExecuteCapture]);

  // the passive loop: every SENSE_INTERVAL_MS while auto capture is on
  useEffect(() => {
    if (!auto || !running) {
      setNextSenseAt(null);
      return;
    }
    void senseOnce();
    setNextSenseAt(Date.now() + SENSE_INTERVAL_MS);
    const id = setInterval(() => {
      void senseOnce();
      setNextSenseAt(Date.now() + SENSE_INTERVAL_MS);
    }, SENSE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [auto, running, senseOnce]);

  // ---- voice_comment -> start process 5 ----
  const save = async (voice: VoiceResult | null) => {
    const inv = inviteRef.current;
    if (!inv) return;
    setSaving(true);
    try {
      await api.newMoment({
        trigger: inv.trigger,
        photo: inv.photo.base64,
        voiceComment: voice?.audio ?? null,
        voiceCommentMime: voice?.mime ?? null,
        voiceTranscript: voice?.transcript ?? '',
        ambientAudio: inv.ambientAudio,
        location: inv.location,
        timestamp: inv.timestamp,
      });
      setInvite(null);
      setToast('Moment saved — it is being processed in the Journal.');
      setTimeout(() => setToast(null), 4000);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  // the invitation closes by itself if the traveller ignores it
  const [inviteTouched, setInviteTouched] = useState(false);
  useEffect(() => {
    setInviteTouched(false);
    if (!invite) return;
    const id = setTimeout(() => !inviteTouchedRef.current && void save(null), INVITE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [invite]); // eslint-disable-line react-hooks/exhaustive-deps
  const inviteTouchedRef = useRef(false);
  inviteTouchedRef.current = inviteTouched;

  const onPointer = (e: React.PointerEvent) => {
    const r = videoRef.current?.getBoundingClientRect();
    if (!r) return;
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    gaze.current.update(x, y);
    setGazeDot({ x, y });
  };

  const g = gaze.current.current();
  const last = log[0]?.result;
  const noInterests = profile.interestCategories.length === 0;

  return (
    <div className="capture">
      <div className="capture-main">
        <div
          className="viewfinder"
          onPointerMove={onPointer}
          onPointerLeave={() => { gaze.current.clear(); setGazeDot(null); }}
        >
          <video ref={videoRef} playsInline />
          {!running && <div className="vf-empty">Start the first-person view to begin.</div>}
          {gazeDot && running && (
            <div className={`gaze ${g && g.dwellMs > 1500 ? 'dwell' : ''}`} style={{ left: `${gazeDot.x * 100}%`, top: `${gazeDot.y * 100}%` }} />
          )}
          {running && (
            <div className="hud">
              <span className={`dot ${auto ? 'on' : ''}`} /> {auto ? (sensing ? 'Sensing…' : `Auto · next check in ${nextSenseAt ? Math.max(0, Math.round((nextSenseAt - now) / 1000)) : '–'} s`) : 'Manual'}
              {Date.now() < cooldownUntil.current && <span> · cooldown</span>}
              <span className="meter"><span style={{ width: `${Math.min(100, level * 400)}%` }} /></span>
            </div>
          )}
          {heard && running && !invite && <div className="heard">“{heard}”</div>}

          {invite && (
            <div className="invite">
              <img src={invite.photo.dataUrl} alt="captured" />
              {/* comment_invitation_1: instruction visual */}
              <div className="invitation">
                <div className="pulse">🎙</div>
                <div>
                  <strong>{invite.trigger === 'auto' ? 'This caught your eye.' : 'Photo taken.'}</strong> Want to say something about it?
                  {invite.reasons && <div className="small muted">{invite.reasons.join(' · ')}</div>}
                </div>
              </div>
              <div className="invite-actions">
                <VoiceInput submitLabel="Save moment" busy={saving} onSubmit={save} onActivity={() => setInviteTouched(true)} compact />
                <div className="row">
                  <button onClick={() => save(null)} disabled={saving}>Save without comment</button>
                  <button className="link" onClick={() => setInvite(null)} disabled={saving}>Discard</button>
                </div>
                {!inviteTouched && <div className="small muted">Saves without a comment in {INVITE_TIMEOUT_MS / 1000} s if ignored.</div>}
              </div>
            </div>
          )}
        </div>

        <div className="controls">
          <div className="seg">
            <button className={source === 'camera' ? 'active' : ''} onClick={() => setSource('camera')} disabled={running}>Camera</button>
            <button className={source === 'file' ? 'active' : ''} onClick={() => setSource('file')} disabled={running}>Video file</button>
          </div>
          {!running && source === 'camera' && <button className="primary" onClick={() => start()}>Start first-person view</button>}
          {!running && source === 'file' && (
            <label className="file">Choose a video… <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && start(e.target.files[0])} /></label>
          )}
          {running && (
            <>
              <button className="capture-btn" onClick={() => tool1ExecuteCapture('manual')} disabled={!!invite} title="Space bar, or say “take a photo”">📸 Capture</button>
              <label className="toggle" title={noInterests ? 'Set up interests first' : ''}>
                <input type="checkbox" checked={auto} disabled={noInterests} onChange={(e) => setAuto(e.target.checked)} /> Auto capture
              </label>
              <button onClick={() => void senseOnce()} disabled={!auto || sensing || !!invite}>Check now</button>
              <button onClick={stop}>Stop</button>
            </>
          )}
        </div>
        <div className="small muted">
          Move the pointer over the view to show where you are looking. Capture with the button, the space bar, or by saying “take a photo”.
          {location ? ` · 📍 ${location.lat.toFixed(4)}, ${location.lon.toFixed(4)}` : ' · location unavailable'}
          {!speechSupported() && ' · speech recognition is not supported in this browser (try Chrome).'}
        </div>
        {error && <div className="error">{error}</div>}
        {toast && <div className="toast">{toast}</div>}
      </div>

      <aside className="sense-panel">
        <h3>Passive sensing</h3>
        {noInterests ? (
          <p className="muted">Auto capture needs your interests — complete Setup → Interests.</p>
        ) : (
          <div className="chips">{profile.interestCategories.map((c) => <span key={c} className="chip">{c}</span>)}</div>
        )}
        {last && (
          <div className="sense-last">
            <div className={`verdict ${last.interest}`}>{last.interest === 'interesting' ? 'Interesting' : 'Not interesting'} · score {last.score}</div>
            <dl>
              <dt>Objects</dt>
              <dd className="chips">
                {last.detectedObjects.length ? last.detectedObjects.map((o, i) => (
                  <span key={i} className={`chip ${o.matchesInterest ? 'match' : ''} ${o.atGaze ? 'gazed' : ''}`} title={o.matchesInterest ?? ''}>
                    {o.atGaze && '👁 '}{o.name}
                  </span>
                )) : <span className="muted">none</span>}
              </dd>
              <dt>Speech emotion</dt><dd>{last.speechEmotion}</dd>
              <dt>Sounds</dt><dd>{last.audioTypes.join(', ') || '–'}</dd>
              <dt>Scene</dt><dd>{last.sceneTransition.replace('_', ' ')}</dd>
            </dl>
            {last.reasons.length > 0 && <ul className="reasons">{last.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          </div>
        )}
        <h4>History</h4>
        <ol className="sense-log">
          {log.map((e) => (
            <li key={e.at}>
              <span className="muted">{new Date(e.at).toLocaleTimeString()}</span>{' '}
              {e.result ? `${e.result.interest === 'interesting' ? '★' : '·'} ${e.result.detectedObjects.slice(0, 3).map((o) => o.name).join(', ')}` : <span className="error-text">{e.error}</span>}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
