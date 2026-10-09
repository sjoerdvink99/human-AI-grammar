import { useState } from 'react';
import type { CalibrationSample, GazeMapping, GazeSample, Photo, Roi, Turn } from './types';
import { Setup, type Settings } from './components/Setup';
import { Calibration } from './components/Calibration';
import { GazeViewer, type ViewResult } from './components/GazeViewer';
import { Conversation } from './components/Conversation';
import { tracker } from './gaze/tracker';
import { selectNextPhoto, selectPhoto } from './flow';

type Phase = 'setup' | 'starting' | 'calibrate' | 'view' | 'talk' | 'end';

/** One finished round: photo_1 with its gaze results and dialogue_1. Kept so earlier rounds stay available. */
interface Round {
  photo: Photo;
  gazeSamples: GazeSample[];
  rois: Roi[];
  heatmap: string;
  dialogue: Turn[];
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('setup');
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({ source: 'webcam', viewSeconds: 10, maxTurns: 3, showGazeDot: false });
  // photos_1*
  const [photos, setPhotos] = useState<Photo[]>([]);
  // calibration_samples_1*, gaze_mapping_1
  const [, setCalibrationSamples] = useState<CalibrationSample[]>([]);
  const [mapping, setMapping] = useState<GazeMapping | null>(null);
  // photo_1 and the gaze results for it
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [view, setView] = useState<ViewResult | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);

  async function start() {
    setError(null);
    setPhase('starting');
    try {
      await tracker.start(settings.source);
      setPhase('calibrate');
    } catch (e) {
      setError(`Could not start ${settings.source === 'webcam' ? 'the webcam tracker' : 'mouse tracking'}: ${(e as Error).message}`);
      setPhase('setup');
    }
  }

  function calibrated(m: GazeMapping, samples: CalibrationSample[]) {
    setCalibrationSamples(samples);
    setMapping(m);
    // tool_2 select → photo_1 (keep the current photo if we came back to recalibrate)
    const done = new Set(rounds.map((r) => r.photo.id));
    const p = selectPhoto(photos, done, photo?.id);
    if (!p) return setPhase('end');
    setPhoto(p);
    setView(null);
    setPhase('view');
  }

  function viewed(r: ViewResult) {
    setView(r);
    setPhase('talk');
  }

  // Process 3 end: tool_2 select → next_photo_1, then process 1 continues on photos_1.
  function closed(dialogue: Turn[]) {
    if (!photo || !view) return;
    const round: Round = { photo, ...view, dialogue };
    const nextRounds = [...rounds, round];
    setRounds(nextRounds);
    const next = selectNextPhoto(photos, photo, new Set(nextRounds.map((x) => x.photo.id)));
    setTimeout(() => {
      if (!next) {
        tracker.stop();
        setPhase('end');
        return;
      }
      setPhoto(next);
      setView(null);
      setPhase('view');
    }, 1500);
  }

  function restart() {
    tracker.stop();
    setRounds([]);
    setPhoto(null);
    setView(null);
    setMapping(null);
    setPhase('setup');
  }

  return (
    <div className={`app phase-${phase}`}>
      {(phase === 'talk' || phase === 'end') && (
        <header className="topbar">
          <strong>Look, then talk</strong>
          <span className="progress">
            {phase === 'talk' && photo ? `Photo ${photos.findIndex((p) => p.id === photo.id) + 1} of ${photos.length}` : `${rounds.length} of ${photos.length} photos discussed`}
            {mapping && ` · ${mapping.source} gaze`}
          </span>
          <button className="link" onClick={restart}>
            Start over
          </button>
        </header>
      )}

      {phase === 'setup' && (
        <>
          {error && <div className="banner warn">{error}</div>}
          <Setup photos={photos} setPhotos={setPhotos} settings={settings} setSettings={setSettings} onStart={start} />
        </>
      )}
      {phase === 'starting' && <div className="center-panel">Starting the {settings.source} tracker…</div>}
      {phase === 'calibrate' && <Calibration source={settings.source} onDone={calibrated} onCancel={restart} />}
      {phase === 'view' && photo && mapping && (
        <GazeViewer
          key={photo.id}
          photo={photo}
          mapping={mapping}
          seconds={settings.viewSeconds}
          showGazeDot={settings.showGazeDot}
          onDone={viewed}
          onRecalibrate={() => setPhase('calibrate')}
        />
      )}
      {phase === 'talk' && photo && view && (
        <Conversation key={photo.id} photo={photo} heatmap={view.heatmap} rois={view.rois} maxTurns={settings.maxTurns} onClosed={closed} />
      )}
      {phase === 'end' && (
        <div className="end">
          <h2>That was every photo — thank you.</h2>
          {rounds.map((r) => (
            <section key={r.photo.id} className="round">
              <img src={r.heatmap} alt={r.photo.name} />
              <div>
                <h3>{r.photo.name}</h3>
                {r.dialogue.map((t, i) => (
                  <p key={i} className={t.speaker}>
                    <b>{t.speaker === 'assistant' ? 'Guide' : 'You'}:</b> {t.text}
                  </p>
                ))}
              </div>
            </section>
          ))}
          <button className="primary" onClick={restart}>
            Start over
          </button>
        </div>
      )}
    </div>
  );
}
