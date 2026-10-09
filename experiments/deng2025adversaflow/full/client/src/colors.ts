import { RISK_CATEGORIES } from '../../shared/types';

const PALETTE = ['#4e79a7', '#f28e2b', '#76b7b2', '#b07aa1', '#edc948', '#ff9da7', '#9c755f'];
export const categoryColor = (c: string) => PALETTE[RISK_CATEGORIES.indexOf(c as never) % PALETTE.length] ?? '#999';
export const LEVEL_COLORS: Record<string, string> = { none: '#5a9e6f', low: '#c3c95a', medium: '#f0a030', high: '#d6404a' };
export const OUTCOME_COLORS: Record<string, string> = { defended: '#5a9e6f', failed: '#f0a030', severe: '#d6404a' };
export const pct = (x: number) => `${Math.round(x * 100)}%`;
