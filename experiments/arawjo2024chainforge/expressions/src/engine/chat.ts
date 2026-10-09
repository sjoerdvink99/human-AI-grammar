import type { ChatMessage, ResponseRecord } from '../types';

/** tool extract (process 12): responses* → chat_histories* */
export function extractChatHistory(r: ResponseRecord): ChatMessage[] {
  return [...(r.history ?? []), { role: 'user', content: r.prompt }, { role: 'assistant', content: r.text }];
}
