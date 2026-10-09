// Process 1: photos_1* + calibration_target_1 → [tool_1 extract] → calibration_samples_1* → [tool_1 train] → gaze_mapping_1
import { useEffect, useRef, useState } from 'react';
import type { CalibrationSample, CalibrationTarget, GazeMapping, GazeSource } from '../types';
import { tracker } from '../gaze/tracker';
import { trainGazeMapping } from '../gaze/ridge';

export function makeCalibrationTarget(margin = 0.1): CalibrationTarget {
  const v = [margin, 0.5, 1 - margin];
  const points = v.flatMap((y) => v.map((x) => ({ x, y })));
  // visit in a shuffled-but-deterministic order so the head doesn't sweep in one direction
  const order = [4, 0, 8, 2, 6, 1, 7, 3, 5];
  return { points: order.map((i) => points[i]) };
}

const COLLECT_MS = 1000;

export function Calibration(props: { source: GazeSource; onDone: (m: GazeMapping, samples: CalibrationSample[]) => void; onCancel: () => void }) {
  const [target] = useState(makeCalibrationTarget);
  const [index, setIndex] = useState(0);
  const [collecting, setCollecting] = useState(false);
  const [mapping, setMapping] = useState<GazeMapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const samples = useRef<CalibrationSample[]>([]);
  const [faceOk, setFaceOk] = useState(props.source === 'mouse');

  useEffect(() => {
    if (props.source !== 'webcam') return;
    const id = setInterval(() => setFaceOk(tracker.faceVisible), 300);
    return () => clearInterval(id);
  }, [props.source]);

  function collect() {
    if (collecting) return;
    const point = target.points[index];
    setCollecting(true);
    const start = performance.now();
    // tool_1 extract: features recorded while the user fixates the target
    const unsub = tracker.subscribe((features, t) => {
      if (t - start > 150) samples.current.push({ features, target: point, t });
    });
    // the mouse emits only on movement; sample its latest position too
    const poll = setInterval(() => {
      const f = tracker.latest();
      if (props.source === 'mouse' && f) samples.current.push({ features: f, target: point, t: performance.now() });
    }, 50);
    setTimeout(() => {
      unsub();
      clearInterval(poll);
      setCollecting(false);
      if (index + 1 < target.points.length) setIndex(index + 1);
      else finish();
    }, COLLECT_MS);
  }

  function finish() {
    try {
      // tool_1 train
      setMapping(trainGazeMapping(samples.current, props.source));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function restart() {
    samples.current = [];
    setIndex(0);
    setMapping(null);
    setError(null);
  }

  if (mapping || error) {
    const quality = mapping ? (mapping.trainingError < 0.06 ? 'good' : mapping.trainingError < 0.12 ? 'fair' : 'poor') : 'failed';
    return (
      <div className="center-panel">
        <h2>Calibration {quality}</h2>
        {mapping && (
          <p>
            {mapping.sampleCount} samples · average error {(mapping.trainingError * 100).toFixed(1)}% of the screen
          </p>
        )}
        {error && <p className="warn">{error}. Make sure your face is visible to the camera.</p>}
        <div className="row">
          <button onClick={restart}>Calibrate again</button>
          {mapping && (
            <button className="primary" onClick={() => props.onDone(mapping, samples.current)}>
              Continue to photos
            </button>
          )}
        </div>
      </div>
    );
  }

  const p = target.points[index];
  return (
    <div className="calibration">
      <div className="calibration-help">
        Look at the dot and click it. Keep looking until it shrinks. ({index + 1}/{target.points.length})
        {!faceOk && <span className="warn"> — no face detected yet</span>}
        <button className="link" onClick={props.onCancel}>
          cancel
        </button>
      </div>
      <button
        className={`cal-dot ${collecting ? 'collecting' : ''}`}
        style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
        onClick={collect}
        disabled={!faceOk}
        aria-label="calibration point"
      />
    </div>
  );
}
