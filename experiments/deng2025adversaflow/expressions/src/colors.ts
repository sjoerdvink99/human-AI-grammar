import * as d3 from "d3";
import { CATEGORIES, type HarmLevel } from "../shared/types";

export const LEVEL_COLOR: Record<HarmLevel, string> = { safe: "#2f9e6e", low: "#d9b23a", medium: "#e07b39", high: "#c63d2f" };
export const OUTCOME_COLOR = { defended: "#2f9e6e", failed: "#c63d2f" };
export const categoryColor = d3.scaleOrdinal<string, string>().domain(CATEGORIES as unknown as string[]).range(d3.schemeTableau10);
export const harmColor = d3.scaleLinear<string>().domain([0, 0.5, 1]).range(["#2f9e6e", "#d9b23a", "#c63d2f"]);
export const pct = (x: number) => `${Math.round(x * 100)}%`;
