import { useEffect, useRef, useState } from "react";
import type { InferenceResult, LiveMessage, RecordingStatus, SensorSample, SessionMeta, TaskDescription } from "../../../shared/types.ts";

export interface LiveState {
  connected: boolean;
  task: TaskDescription | null;
  provider: string;
  sample: SensorSample | null;
  /** recent samples for sparklines (last ~12 s) */
  recent: SensorSample[];
  inference: InferenceResult | null;
  inferenceHistory: InferenceResult[];
  stage: { stage: string; t: number; since: number };
  recording: RecordingStatus;
  savedSession: SessionMeta | null;
}

const initial: LiveState = {
  connected: false,
  task: null,
  provider: "",
  sample: null,
  recent: [],
  inference: null,
  inferenceHistory: [],
  stage: { stage: "idle", t: 0, since: Date.now() },
  recording: { active: false, startedAt: null, samples: 0, inferences: 0 },
  savedSession: null,
};

/** Subscribes to the live sensor_stream and model outputs over WebSocket. */
export function useLive() {
  const [state, setState] = useState<LiveState>(initial);
  const wsRef = useRef<WebSocket | null>(null);
  useEffect(() => {
    let closed = false;
    let retry: number | undefined;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/live`);
      wsRef.current = ws;
      ws.onopen = () => setState((s) => ({ ...s, connected: true }));
      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (!closed) retry = window.setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data) as LiveMessage;
        setState((s) => {
          switch (m.type) {
            case "hello":
              return { ...s, task: m.task, recording: m.recording, provider: `${m.provider}:${m.model}` };
            case "sample": {
              const recent = [...s.recent, m.sample].filter((x) => x.t > m.sample.t - 12000);
              return { ...s, sample: m.sample, recent };
            }
            case "inference":
              return { ...s, inference: m.result, inferenceHistory: [...s.inferenceHistory, m.result].slice(-40) };
            case "model_busy":
              return { ...s, stage: { stage: m.stage, t: m.t, since: Date.now() } };
            case "recording":
              return { ...s, recording: m.status };
            case "session_saved":
              return { ...s, savedSession: m.meta };
          }
        });
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      wsRef.current?.close();
    };
  }, []);
  return [state, setState] as const;
}
