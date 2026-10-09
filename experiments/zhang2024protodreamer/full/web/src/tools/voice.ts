// tool_2 translate: spoken_requirements (audio) -> requirements (language), via the browser Web Speech API.
export interface VoiceSession {
  stop(): void;
}

export function voiceSupported(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function startVoice(
  onText: (finalText: string, interim: string) => void,
  onEnd: (error?: string) => void,
  lang = navigator.language || 'en-US',
): VoiceSession {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = (e: any) => {
    let final = '';
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) final += t;
      else interim += t;
    }
    onText(final, interim);
  };
  rec.onerror = (e: any) => onEnd(e.error);
  rec.onend = () => onEnd();
  rec.start();
  return { stop: () => rec.stop() };
}
