// Shared types. Names follow the design identifiers (without version suffix).

/** Normalized rectangle: all values in 0..1 relative to the screen. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A zone: artifact spatial. Used for zone_templates entries, recommendation_zones,
 *  arrangement_zones, optimized_zones and occlusion_zones. */
export interface Zone extends Rect {
  id: string;
  /** Only set on optimized_zones: the app the zone holds. */
  appId?: string;
}

/** zone_templates: artifact spatial (collection). */
export interface ZoneTemplate {
  id: string;
  name: string;
  zones: Rect[];
}

/** An app from the fixed catalog (categorical values for recommended_apps / app_decisions). */
export interface App {
  id: string;
  name: string;
  color: string;
  category: string;
  /** Preferred shape: wide, tall, small, large. Used by the cost matrix. */
  prefers: "wide" | "tall" | "small" | "large";
  /** Minimum comfortable size, normalized. */
  minW: number;
  minH: number;
}

/** interaction_logs: artifact record (collection). */
export interface InteractionLog {
  timestamp: string;
  appId: string;
  action: "open" | "focus" | "close" | "move" | "accept" | "reject";
  goal?: string;
  durationSec?: number;
}

/** layout_constraints: instruction record. */
export interface LayoutConstraints {
  maxApps: number;
  minZoneWidth: number; // normalized
  minZoneHeight: number; // normalized
  pinnedApps: string[];
  excludedApps: string[];
  gap: number; // normalized gap between windows
}

/** recommended_apps + relevance_scores (aligned lists). */
export interface AppRecommendation {
  appId: string;
  relevance: number; // 0..1
  reason: string;
}

/** cost_matrix: evaluation tabular — rows = apps, cols = zones. */
export interface CostMatrix {
  appIds: string[];
  zoneIds: string[];
  costs: number[][];
}

/** app_assignments: artifact record. */
export interface AppAssignment {
  appId: string;
  zoneId: string;
  rationale: string;
}

/** A window on the screen (windows / suggested_workspace / confirmed_workspace). */
export interface WindowRect extends Rect {
  id: string;
  appId: string;
  z: number;
  status: "live" | "suggested";
}

/** suggested_workspace / confirmed_workspace: artifact spatial. */
export interface Workspace {
  windows: WindowRect[];
}

/** app_decisions: selection categorical (collection). */
export type AppDecision = "accept" | "reject";
export type AppDecisions = Record<string, AppDecision>;

/** spatial_edit: instruction spatial. */
export interface SpatialEdit {
  windowId: string;
  /** Point (normalized) where the window was dropped. */
  dropX: number;
  dropY: number;
}

/** overlap_warning: evaluation visual — the overlap regions to render. */
export interface OverlapWarning {
  regions: (Rect & { occlusionId: string; targetId: string; kind: "zone" | "window" })[];
}
