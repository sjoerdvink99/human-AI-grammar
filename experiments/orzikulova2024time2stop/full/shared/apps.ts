// available_apps: the apps installed on the (simulated) phone.
export type AppCategory = 'social' | 'video' | 'game' | 'messaging' | 'news' | 'productivity' | 'utility';

export interface AppInfo {
  id: string;
  name: string;
  category: AppCategory;
  color: string;
  glyph: string;
}

export const AVAILABLE_APPS: AppInfo[] = [
  { id: 'instagram', name: 'Instagram', category: 'social', color: '#c13584', glyph: '◎' },
  { id: 'tiktok', name: 'TikTok', category: 'video', color: '#111111', glyph: '♪' },
  { id: 'youtube', name: 'YouTube', category: 'video', color: '#e62117', glyph: '▶' },
  { id: 'facebook', name: 'Facebook', category: 'social', color: '#1877f2', glyph: 'f' },
  { id: 'x', name: 'X', category: 'social', color: '#222222', glyph: '✕' },
  { id: 'reddit', name: 'Reddit', category: 'social', color: '#ff4500', glyph: '◉' },
  { id: 'candy', name: 'Candy Match', category: 'game', color: '#ff7eb6', glyph: '◆' },
  { id: 'whatsapp', name: 'WhatsApp', category: 'messaging', color: '#25d366', glyph: '✆' },
  { id: 'kakaotalk', name: 'Chat', category: 'messaging', color: '#f9e000', glyph: '✉' },
  { id: 'news', name: 'News', category: 'news', color: '#4a4a8a', glyph: 'N' },
  { id: 'mail', name: 'Mail', category: 'productivity', color: '#2b7de9', glyph: '@' },
  { id: 'calendar', name: 'Calendar', category: 'productivity', color: '#f2f2f2', glyph: '31' },
  { id: 'maps', name: 'Maps', category: 'utility', color: '#34a853', glyph: '⌖' },
  { id: 'camera', name: 'Camera', category: 'utility', color: '#555555', glyph: '◘' },
];

export const ENTERTAINMENT: AppCategory[] = ['social', 'video', 'game'];

export function appById(id: string): AppInfo | undefined {
  return AVAILABLE_APPS.find((a) => a.id === id);
}
