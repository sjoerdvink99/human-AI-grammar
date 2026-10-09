import type { App, ZoneTemplate, LayoutConstraints } from "./types.js";

export const APPS: App[] = [
  { id: "browser", name: "Browser", color: "#3b82f6", category: "web", prefers: "large", minW: 0.3, minH: 0.4 },
  { id: "editor", name: "Code Editor", color: "#8b5cf6", category: "dev", prefers: "large", minW: 0.35, minH: 0.45 },
  { id: "terminal", name: "Terminal", color: "#111827", category: "dev", prefers: "wide", minW: 0.25, minH: 0.2 },
  { id: "docs", name: "Documents", color: "#2563eb", category: "writing", prefers: "tall", minW: 0.3, minH: 0.5 },
  { id: "sheets", name: "Spreadsheet", color: "#16a34a", category: "data", prefers: "wide", minW: 0.35, minH: 0.35 },
  { id: "slides", name: "Slides", color: "#ea580c", category: "writing", prefers: "large", minW: 0.35, minH: 0.4 },
  { id: "mail", name: "Mail", color: "#0ea5e9", category: "communication", prefers: "tall", minW: 0.25, minH: 0.4 },
  { id: "chat", name: "Team Chat", color: "#db2777", category: "communication", prefers: "tall", minW: 0.2, minH: 0.35 },
  { id: "calendar", name: "Calendar", color: "#dc2626", category: "planning", prefers: "small", minW: 0.2, minH: 0.25 },
  { id: "notes", name: "Notes", color: "#ca8a04", category: "writing", prefers: "small", minW: 0.15, minH: 0.25 },
  { id: "pdf", name: "PDF Reader", color: "#b91c1c", category: "reading", prefers: "tall", minW: 0.25, minH: 0.5 },
  { id: "video", name: "Video Call", color: "#059669", category: "communication", prefers: "small", minW: 0.2, minH: 0.25 },
  { id: "music", name: "Music", color: "#65a30d", category: "media", prefers: "small", minW: 0.15, minH: 0.15 },
  { id: "files", name: "Files", color: "#64748b", category: "system", prefers: "small", minW: 0.2, minH: 0.3 },
  { id: "maps", name: "Maps", color: "#0d9488", category: "web", prefers: "large", minW: 0.3, minH: 0.35 },
  { id: "design", name: "Design Tool", color: "#c026d3", category: "creative", prefers: "large", minW: 0.4, minH: 0.5 },
];

export const APP_BY_ID: Record<string, App> = Object.fromEntries(APPS.map((a) => [a.id, a]));

const r = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/** zone_templates_1 */
export const ZONE_TEMPLATES: ZoneTemplate[] = [
  { id: "full", name: "Full screen", zones: [r(0, 0, 1, 1)] },
  { id: "halves", name: "Two columns", zones: [r(0, 0, 0.5, 1), r(0.5, 0, 0.5, 1)] },
  { id: "main-side", name: "Main + sidebar", zones: [r(0, 0, 0.7, 1), r(0.7, 0, 0.3, 1)] },
  { id: "thirds", name: "Three columns", zones: [r(0, 0, 1 / 3, 1), r(1 / 3, 0, 1 / 3, 1), r(2 / 3, 0, 1 / 3, 1)] },
  { id: "priority", name: "Priority grid", zones: [r(0, 0, 0.6, 1), r(0.6, 0, 0.4, 0.5), r(0.6, 0.5, 0.4, 0.5)] },
  { id: "quad", name: "Quadrants", zones: [r(0, 0, 0.5, 0.5), r(0.5, 0, 0.5, 0.5), r(0, 0.5, 0.5, 0.5), r(0.5, 0.5, 0.5, 0.5)] },
  { id: "top-bottom", name: "Rows", zones: [r(0, 0, 1, 0.6), r(0, 0.6, 1, 0.4)] },
  { id: "center-focus", name: "Center focus", zones: [r(0, 0, 0.2, 1), r(0.2, 0, 0.6, 1), r(0.8, 0, 0.2, 1)] },
];

export const DEFAULT_CONSTRAINTS: LayoutConstraints = {
  maxApps: 4,
  minZoneWidth: 0.15,
  minZoneHeight: 0.15,
  pinnedApps: [],
  excludedApps: [],
  gap: 0.008,
};
