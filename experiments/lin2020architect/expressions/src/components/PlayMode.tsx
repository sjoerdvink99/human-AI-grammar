// Process 3 — play.
// virtual_scene + camera_feed -> [tool_4 translate] player_view + game_state -> [human_2 interact] player_action
// -> [model_2 extract] object_boxes* -> [tool_1 translate] object_poses* -> [tool_4 execute] game_state (loop)
import { useRef, useState } from 'react';
import type { GameState, ObjectBox, PlayerAction } from '../../shared/types.ts';
import type { AppState } from '../state.ts';
import type { CameraHandle } from './CameraPanel.tsx';
import { extractObjectBoxes } from '../api.ts';
import { boxesToPoses } from '../tools/poses.ts';
import { executeTurn, START_LIVES, translateScene } from '../tools/engine.ts';
import { SceneView, type SpriteSpec } from './SceneView.tsx';

export function PlayMode({ app, camera }: { app: AppState; camera: React.RefObject<CameraHandle | null> }) {
  const [game, setGame] = useState<GameState | null>(null); // game_state_1
  const [action, setAction] = useState<PlayerAction | null>(null); // player_action_1
  const [boxes, setBoxes] = useState<ObjectBox[]>([]); // object_boxes_1 (latest)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTracks, setShowTracks] = useState(true);
  const trackCounter = useRef(0);
  const feed = app.cameraFeed;

  const start = () => {
    trackCounter.current = 0;
    setGame(translateScene(app.virtualScene, app.allAssets)); // tool_4 translate
    setBoxes([]);
    setAction(null);
    setError(null);
  };

  // human_2 interact -> model_2 extract -> tool_1 translate -> tool_4 execute
  const onTap = async (pt: { x: number; y: number }) => {
    if (!game || busy || game.status !== 'playing') return;
    const act: PlayerAction = { x: pt.x, y: pt.y, t: Date.now() };
    setAction(act);
    setBusy(true);
    setError(null);
    try {
      const frame = camera.current?.capture() ?? feed;
      if (!frame) throw new Error('No camera frame');
      const objectBoxes = await extractObjectBoxes(frame.dataUrl, act, { turn: game.turn, score: game.score });
      setBoxes(objectBoxes);
      const poses = boxesToPoses(objectBoxes, game.tracks, () => `obj_${++trackCounter.current}`);
      setGame((g) => (g ? executeTurn(g, act, poses, frame.width / frame.height) : g));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!feed) return <p className="muted">Choose a camera feed first.</p>;

  if (!game) {
    return (
      <div className="panel center-panel">
        <h3>Play the virtual scene</h3>
        <p>
          The scene has <b>{app.virtualScene.placements.length}</b> proxies. Tap a spot in the view to touch it. The
          model finds the physical objects in the current camera frame. A proxy reacts only when a real object is at the
          spot you touch. Proxies move with the physical objects they sit on.
        </p>
        <button className="primary" onClick={start} disabled={!app.virtualScene.placements.length}>Start game</button>
      </div>
    );
  }

  // player_view: camera frame + live entities (+ tracked object poses)
  const sprites: SpriteSpec[] = game.entities.flatMap((e) => {
    const asset = app.allAssets.find((a) => a.id === e.assetId);
    return asset && e.alive ? [{ key: e.uid, asset, x: e.x, y: e.y, scale: e.scale, rotation: e.rotation }] : [];
  });

  return (
    <div className="mode-layout">
      <div className="stage">
        <SceneView frame={feed.dataUrl} width={feed.width} height={feed.height} sprites={sprites}
          cursor={busy ? 'progress' : 'crosshair'} onPointerDown={onTap}>
          {(W, H) => (
            <>
              {showTracks && game.tracks.map((p) => (
                <g key={p.trackId} pointerEvents="none">
                  <rect x={(p.cx - p.w / 2) * W} y={(p.cy - p.h / 2) * H} width={p.w * W} height={p.h * H} className="track-box" />
                  <text x={(p.cx - p.w / 2) * W + 3} y={(p.cy - p.h / 2) * H + 12} className="track-label">{p.label} · {p.trackId}</text>
                </g>
              ))}
              {action && (
                <circle cx={action.x * W} cy={action.y * H} r={busy ? 14 : 9} className={busy ? 'tap pulse' : 'tap'} pointerEvents="none" />
              )}
            </>
          )}
        </SceneView>
        <div className="btn-row">
          <span className="muted small">
            {busy ? 'Model is detecting physical objects…' : game.status === 'playing' ? 'Tap a spot to touch it.' : 'Game finished.'}
          </span>
          <label className="small"><input type="checkbox" checked={showTracks} onChange={(e) => setShowTracks(e.target.checked)} /> show tracked objects</label>
        </div>
        {error && <p className="error">{error} — tap again to retry.</p>}
      </div>
      <aside className="side">
        <section className="panel hud">
          <h3>Game state</h3>
          <div className="hud-row">
            <div><span className="big">{game.score}</span><span className="muted small">score</span></div>
            <div><span className="big">{'♥'.repeat(Math.max(0, game.lives))}{'♡'.repeat(Math.max(0, START_LIVES - game.lives))}</span><span className="muted small">lives</span></div>
            <div><span className="big">{game.turn}</span><span className="muted small">turn</span></div>
          </div>
          <p>
            Treasures left: {game.entities.filter((e) => e.alive && e.behaviour === 'collect').length} · status:{' '}
            <b className={`status-${game.status}`}>{game.status}</b>
          </p>
          <button onClick={start}>Restart</button>
        </section>
        <section className="panel">
          <h3>Events</h3>
          <ol className="events">{game.events.map((e, i) => <li key={i}>{e}</li>)}</ol>
        </section>
        <section className="panel">
          <h3>Detected objects (last turn)</h3>
          {boxes.length === 0 ? <p className="muted small">None yet.</p> : (
            <ul className="small">{game.tracks.map((p) => <li key={p.trackId}>{p.trackId}: {p.label}{(p.dx || p.dy) ? ` (moved ${Math.round(Math.hypot(p.dx, p.dy) * 100)}%)` : ''}</li>)}</ul>
          )}
        </section>
      </aside>
    </div>
  );
}
