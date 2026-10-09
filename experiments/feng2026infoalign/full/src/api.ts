// Client for the model operations. Each function maps to one [model op] in design.json.
import type {
  ChartSpec,
  Highlight,
  Icon,
  IconKeyword,
  Palette,
  StoryLink,
  StoryPiece,
  StoryUnit,
  Style,
} from '../shared/types.ts';

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  // P1.1 [model_1 extract]
  extractStoryPieces: (sourceText: string, storyGoal: string) =>
    post<{ pieces: StoryPiece[]; links: StoryLink[] }>('/api/story/pieces', { sourceText, storyGoal }),
  // P1.2 [model_1 extract]
  extractStoryUnits: (sourceText: string, storyGoal: string, pieces: StoryPiece[], links: StoryLink[]) =>
    post<{ units: StoryUnit[] }>('/api/story/units', { sourceText, storyGoal, pieces, links }),
  // P2.1 [model_1 extract]
  extractHighlights: (units: StoryUnit[]) => post<{ highlights: Highlight[] }>('/api/encodings/highlights', { units }),
  // P2.2 [model_1 generate]~
  generateIconKeywords: (units: StoryUnit[], highlights: Highlight[], pieceIds: string[]) =>
    post<{ iconKeywords: IconKeyword[] }>('/api/encodings/icon-keywords', { units, highlights, pieceIds }),
  // P2.3 [model_1 translate]
  translateCharts: (units: StoryUnit[], highlights: Highlight[]) =>
    post<{ charts: ChartSpec[] }>('/api/encodings/charts', { units, highlights }),
  // P3.1 [model_1 generate]~
  generateStyle: (pieces: StoryPiece[], units: StoryUnit[], iconKeywords: IconKeyword[]) =>
    post<{ style: Style }>('/api/style', { pieces, units, iconKeywords }),
  // P3.3 [model_2 generate]~
  generateIcons: (style: Style, iconKeywords: IconKeyword[]) => post<{ icons: Icon[] }>('/api/icons', { style, iconKeywords }),
  // P4.2 [model_1 generate]~
  refreshColors: (style: Style, pieces: StoryPiece[], previous: Palette[]) =>
    post<{ style: Style }>('/api/style/refresh', { style, pieces, previous }),
};
