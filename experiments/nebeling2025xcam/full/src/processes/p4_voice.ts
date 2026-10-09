import type { App } from '../app';
import type { VoiceTarget } from '../types';
import { parseCommand } from './commandParser';
import type { Viewfinder } from './p3_viewfinder';

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

/**
 * tool_2 — speech recognition library (browser Web Speech API).
 * translate: utterance (push-to-talk microphone audio) → spoken_command (text).
 */
export class SpeechRecognizer {
  private rec: Rec | null = null;
  readonly supported: boolean;
  listening = false;

  constructor(private onText: (text: string, final: boolean) => void, private onState: (s: string) => void) {
    const Ctor = (window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    this.supported = typeof Ctor === 'function';
    if (!this.supported) return;
    const rec = new (Ctor as new () => Rec)();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let text = '';
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        final = e.results[i].isFinal;
      }
      this.onText(text.trim(), final);
    };
    rec.onerror = (e) => this.onState(`error: ${e.error}`);
    rec.onend = () => {
      this.listening = false;
      this.onState('idle');
    };
    this.rec = rec;
  }

  start() {
    if (!this.rec || this.listening) return;
    this.listening = true;
    this.onState('listening');
    try {
      this.rec.start();
    } catch {
      /* already started */
    }
  }

  stop() {
    if (!this.rec || !this.listening) return;
    this.onState('processing');
    this.rec.stop();
  }
}

/**
 * Process 4 — Voice-directed object targeting.
 *   [human specify] → utterance (hold the Talk button, V key, or the left controller's X button)
 *   [tool_2 translate] → spoken_command
 *   [tool_1 extract] → voice_target
 *   [tool_1 modify] → camera_5
 *   [tool_1 translate] → view_4
 */
export class VoiceTargeting {
  readonly speech: SpeechRecognizer;
  spokenCommand = '';
  voiceTarget: VoiceTarget | null = null;
  state = 'idle';
  private pendingFinal = '';
  onUpdate: () => void = () => {};

  constructor(private app: App, private viewfinder: Viewfinder) {
    this.speech = new SpeechRecognizer(
      (text, final) => {
        this.spokenCommand = text;
        if (final) this.pendingFinal = text;
        this.onUpdate();
      },
      (s) => {
        this.state = s;
        // when recognition ends, act on the last transcript
        if (s === 'idle' && (this.pendingFinal || this.spokenCommand)) {
          const text = this.pendingFinal || this.spokenCommand;
          this.pendingFinal = '';
          this.handleCommand(text);
        }
        this.onUpdate();
      },
    );
    window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'v' && !e.repeat && !isTyping(e)) this.pushToTalk(true);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key.toLowerCase() === 'v' && !isTyping(e)) this.pushToTalk(false);
    });
  }

  /** [human specify] → utterance */
  pushToTalk(down: boolean) {
    if (!this.speech.supported) return;
    if (down) {
      this.spokenCommand = '';
      this.pendingFinal = '';
      this.app.log(4, 'human specify → utterance', 'push-to-talk');
      this.speech.start();
    } else this.speech.stop();
  }

  /** spoken_command (from tool_2, or typed when speech recognition is unavailable) → extract → modify */
  handleCommand(text: string) {
    this.spokenCommand = text;
    this.app.log(4, 'tool_2 translate → spoken_command', `"${text}"`);
    const objects = [...this.app.world.objects.values()].map((o) => o.info);
    this.voiceTarget = parseCommand(text, objects);
    if (!this.voiceTarget) {
      this.app.log(4, 'tool_1 extract → voice_target', 'no object matched');
      this.onUpdate();
      return;
    }
    this.app.log(4, 'tool_1 extract → voice_target', `${this.voiceTarget.verb} ${this.voiceTarget.objectName || ''}`);
    this.modify(this.voiceTarget);
    this.onUpdate();
  }

  /** [tool_1 modify] → camera_5 */
  modify(v: VoiceTarget) {
    const rig = this.app.cameras.operated;
    switch (v.verb) {
      case 'release':
        rig.setTarget(null, null);
        break;
      case 'focus': {
        const p = this.app.world.aimPoint(v.objectId);
        if (p) rig.record.focusDistance = rig.three.position.distanceTo(p);
        break;
      }
      case 'frame':
        this.viewfinder.modify([v.objectId], this.app.operator);
        rig.setTarget(v.objectId, 'voice');
        break;
      default:
        rig.setTarget(v.objectId, 'voice');
    }
    this.app.log(4, 'tool_1 modify → camera_5', `${v.verb} ${v.objectName}`);
  }
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
}
