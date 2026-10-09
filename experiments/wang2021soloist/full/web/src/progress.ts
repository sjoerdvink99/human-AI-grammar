// tool_2 translate (processes 4 & 5): region_stages + scores -> progress_view.
import {
  BarController, BarElement, CategoryScale, Chart, Legend, LinearScale, LineController,
  LineElement, PointElement, Tooltip,
} from "chart.js";
import { STAGE_COLORS, effectiveScore, type Attempt, type Region, type Stage } from "./api";

Chart.register(BarController, BarElement, CategoryScale, LinearScale, LineController, LineElement,
  PointElement, Tooltip, Legend);

let regionsChart: Chart | null = null;
let attemptsChart: Chart | null = null;

export function renderProgress(
  regionsCanvas: HTMLCanvasElement, attemptsCanvas: HTMLCanvasElement,
  regions: Region[], attempts: Attempt[], stages: Record<string, Stage>, focusRegion: string | null,
): void {
  // Across regions: best score per region, coloured by learning stage.
  const best = regions.map((r) => {
    const s = attempts.filter((a) => a.region_id === r.id).map(effectiveScore).filter((v): v is number => v != null);
    return s.length ? Math.max(...s) : 0;
  });
  regionsChart?.destroy();
  regionsChart = new Chart(regionsCanvas, {
    type: "bar",
    data: {
      labels: regions.map((r) => r.label),
      datasets: [{
        label: "Best score", data: best,
        backgroundColor: regions.map((r) => STAGE_COLORS[stages[r.id] ?? "New"]),
        borderColor: regions.map((r) => (r.id === focusRegion ? "#111827" : "transparent")), borderWidth: 2,
        minBarLength: 3,
      }],
    },
    options: {
      animation: false, maintainAspectRatio: false,
      scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { afterLabel: (c) => `Stage: ${stages[regions[c.dataIndex].id] ?? "New"}` } },
      },
    },
  });

  // Over time: score of each attempt on the focused region.
  const mine = attempts.filter((a) => a.region_id === focusRegion);
  attemptsChart?.destroy();
  attemptsChart = new Chart(attemptsCanvas, {
    type: "line",
    data: {
      labels: mine.map((_, i) => `#${i + 1}`),
      datasets: [
        { label: "Score", data: mine.map((a) => effectiveScore(a)), borderColor: "#2f6fae",
          backgroundColor: "#2f6fae", tension: 0.2 },
        { label: "Automatic", data: mine.map((a) => a.auto_score), borderColor: "#9aa3ad",
          backgroundColor: "#9aa3ad", borderDash: [4, 4], pointRadius: 2 },
      ],
    },
    options: {
      animation: false, maintainAspectRatio: false,
      scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10 } } },
    },
  });
}
