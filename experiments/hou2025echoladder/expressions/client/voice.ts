// [model_2 translate] voice_request (audio) → request (language).
// Provider: the browser's speech-recognition model (Web Speech API). Claude cannot transcribe audio
// and no local speech model is installed; swap transcribe() to change provider.

export interface Transcriber {
  supported: boolean;
  start(onPartial: (text: string) => void): Promise<string>; // resolves with the final transcript
  stop(): void;
}

export function createTranscriber(): Transcriber {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let rec: any = null;
  return {
    supported: !!SR,
    start(onPartial) {
      return new Promise((resolve, reject) => {
        if (!SR) { reject(new Error('Speech recognition not supported in this browser')); return; }
        rec = new SR();
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.continuous = true;
        let finalText = '';
        rec.onresult = (e: any) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
            else interim += e.results[i][0].transcript;
          }
          onPartial((finalText + interim).trim());
        };
        rec.onerror = (e: any) => reject(new Error(e.error || 'speech error'));
        rec.onend = () => resolve(finalText.trim());
        rec.start();
      });
    },
    stop() { rec?.stop(); },
  };
}
