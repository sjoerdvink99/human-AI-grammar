// tool_3 execute: the projector output. Put this window full-screen on a projector aimed at the paper.
import type { ProjectedView } from "./types";

const img = document.getElementById("view") as HTMLImageElement;
const help = document.getElementById("help") as HTMLDivElement;
const KEY = "system-x-calibration";
const cal = { x: 0, y: 0, scale: 1, rot: 0, showHelp: true, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };

function apply() {
  img.style.transform = `translate(${cal.x}px, ${cal.y}px) scale(${cal.scale}) rotate(${cal.rot}deg)`;
  help.style.display = cal.showHelp ? "block" : "none";
  help.textContent =
    "Align with the paper: arrows move · +/- scale · [ ] rotate · f full-screen · h hide this · 0 reset";
  localStorage.setItem(KEY, JSON.stringify(cal));
}

const channel = new BroadcastChannel("system-x-projector");
channel.onmessage = (e: MessageEvent<ProjectedView | string>) => {
  if (typeof e.data === "string") return;
  img.src = e.data.image;
  document.title = `Projector — view ${e.data.which}: ${e.data.caption}`;
};
channel.postMessage("hello");

window.addEventListener("keydown", (e) => {
  const step = e.shiftKey ? 20 : 4;
  switch (e.key) {
    case "ArrowLeft": cal.x -= step; break;
    case "ArrowRight": cal.x += step; break;
    case "ArrowUp": cal.y -= step; break;
    case "ArrowDown": cal.y += step; break;
    case "+": case "=": cal.scale *= 1.02; break;
    case "-": cal.scale /= 1.02; break;
    case "[": cal.rot -= 1; break;
    case "]": cal.rot += 1; break;
    case "h": cal.showHelp = !cal.showHelp; break;
    case "0": Object.assign(cal, { x: 0, y: 0, scale: 1, rot: 0 }); break;
    case "f": document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); break;
    default: return;
  }
  apply();
});
apply();
