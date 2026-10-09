import type { ProjectedView } from "./types";

/** [tool_1 translate]: request -> capture. Snapshots whichever source the request names. */
export interface CaptureSourceHandle {
  snapshot(): string | null; // PNG data URL
}

export function translateRequestToCapture(source: CaptureSourceHandle | null): string {
  const shot = source?.snapshot();
  if (!shot) throw new Error("Nothing to capture — is the camera running?");
  return shot;
}

/** [tool_3 execute]: show a view in the projector window (and the in-app preview). */
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("system-x-projector") : null;
let last: ProjectedView | null = null;

export function projectView(view: ProjectedView) {
  last = view;
  channel?.postMessage(view);
}

// a newly opened projector window asks for the current view
channel?.addEventListener("message", (e) => {
  if (e.data === "hello" && last) channel.postMessage(last);
});

export function openProjector() {
  window.open("/projector.html", "system-x-projector", "width=900,height=700");
}
