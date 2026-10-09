// [tool_4 select]: r9 (genre) + r10 (tone) -> r15 (layout template record)

export const GENRES = ['article', 'dashboard', 'infographic'];
export const TONES = ['neutral', 'formal', 'casual', 'journalistic'];

const BASE = {
  article: { genre: 'article', grid: 2, textWidth: 'full', chartWidth: 'full', imageWidth: 'half', heroImage: true, maxWidth: 760, headerStyle: 'serif-large' },
  dashboard: { genre: 'dashboard', grid: 2, textWidth: 'half', chartWidth: 'half', imageWidth: 'half', heroImage: false, maxWidth: 1100, headerStyle: 'compact' },
  infographic: { genre: 'infographic', grid: 2, textWidth: 'full', chartWidth: 'full', imageWidth: 'half', heroImage: true, maxWidth: 820, headerStyle: 'banner' },
};

const TONE_STYLE = {
  neutral: { palette: ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#9c755f'], font: 'system-ui, sans-serif', headingFont: 'system-ui, sans-serif', accent: '#4e79a7', background: '#ffffff' },
  formal: { palette: ['#1f3b57', '#7f8c9a', '#a3b8c8', '#c9a227', '#5b6c7d', '#d8dee4', '#3f6f8f', '#8c6d46'], font: 'Georgia, serif', headingFont: 'Georgia, serif', accent: '#1f3b57', background: '#fdfdfb' },
  casual: { palette: ['#ff7f50', '#2ec4b6', '#ffbf69', '#9b5de5', '#00bbf9', '#f15bb5', '#8ac926', '#6a4c93'], font: '"Trebuchet MS", system-ui, sans-serif', headingFont: '"Trebuchet MS", system-ui, sans-serif', accent: '#ff7f50', background: '#fffaf3' },
  journalistic: { palette: ['#c0392b', '#2c3e50', '#95a5a6', '#e67e22', '#16a085', '#7f8c8d', '#d35400', '#34495e'], font: 'Georgia, "Times New Roman", serif', headingFont: '"Helvetica Neue", Arial, sans-serif', accent: '#c0392b', background: '#ffffff' },
};

export function tool4SelectTemplate(r9, r10) {
  const genre = GENRES.includes(r9) ? r9 : 'article';
  const tone = TONES.includes(r10) ? r10 : 'neutral';
  return { id: `${genre}-${tone}`, ...BASE[genre], tone, ...TONE_STYLE[tone] };
}
