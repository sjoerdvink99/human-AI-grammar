// tool_5 = video segment playback (deterministic).

export const PLAYBACK_STATES = ['playing', 'paused', 'stopped'];

export class SegmentPlayer {
  constructor(video, { onState } = {}) {
    this.video = video;
    this.clip = null; // clip_1: { url, start, end, text }
    this.playback_state = 'stopped';
    this.onState = onState;
    video.addEventListener('timeupdate', () => {
      if (this.clip && video.currentTime >= this.clip.end) { video.pause(); this.#set('stopped'); }
    });
    video.addEventListener('pause', () => { if (this.playback_state === 'playing') this.#set('paused'); });
    video.addEventListener('play', () => this.#set('playing'));
  }
  #set(s) { if (this.playback_state !== s) { this.playback_state = s; this.onState?.(s, this.clip); } }

  /** tool_5 execute (process 6): play the selected segment of video_recipe. */
  async playSegment(url, start, end, text = '') {
    await this.select(url, start, end, text);
    await this.video.play();
    return this.clip;
  }

  /** Load clip_1 (cued at its start, not playing) so playback commands apply to it. */
  async select(url, start, end, text = '') {
    this.clip = { url, start, end, text };
    if (!this.video.src.endsWith(url)) {
      this.video.src = url;
      await new Promise((r, j) => {
        this.video.addEventListener('loadedmetadata', r, { once: true });
        this.video.addEventListener('error', () => j(new Error('video cannot be loaded')), { once: true });
      });
    }
    this.video.currentTime = start;
    this.#set('stopped');
    return this.clip;
  }

  /** tool_5 execute (process 7): playback_instruction → playback_state. */
  execute(instruction) {
    const cmd = parsePlaybackInstruction(instruction);
    const v = this.video;
    if (!this.clip) return { command: cmd, playback_state: this.playback_state, error: 'No clip has been selected yet.' };
    switch (cmd) {
      case 'play':
        if (v.currentTime >= this.clip.end - 0.05) v.currentTime = this.clip.start;
        v.play(); break;
      case 'pause': v.pause(); this.#set('paused'); break;
      case 'stop': v.pause(); v.currentTime = this.clip.start; this.#set('stopped'); break;
      case 'replay': v.currentTime = this.clip.start; v.play(); break;
      case 'back': v.currentTime = Math.max(this.clip.start, v.currentTime - 5); break;
      case 'slower': v.playbackRate = Math.max(0.5, v.playbackRate - 0.25); break;
      case 'faster': v.playbackRate = Math.min(2, v.playbackRate + 0.25); break;
      default: return { command: null, playback_state: this.playback_state, error: `Sorry, I can play, pause, stop, replay, go back, slower or faster. I heard "${instruction}".` };
    }
    return { command: cmd, playback_state: cmd === 'pause' ? 'paused' : cmd === 'stop' ? 'stopped' : (cmd === 'play' || cmd === 'replay') ? 'playing' : this.playback_state };
  }
}

/** Deterministic parse of a transcribed playback command. */
export function parsePlaybackInstruction(text) {
  const t = ` ${String(text).toLowerCase().replace(/[^a-z\s]/g, ' ')} `;
  if (/\b(replay|again|restart|from the (start|beginning)|start over)\b/.test(t)) return 'replay';
  if (/\b(back|rewind)\b/.test(t)) return 'back';
  if (/\bslow/.test(t)) return 'slower';
  if (/\b(fast|speed up|quicker)\b/.test(t)) return 'faster';
  if (/\b(stop|close)\b/.test(t)) return 'stop';
  if (/\b(pause|wait|hold|hang on)\b/.test(t)) return 'pause';
  if (/\b(play|resume|continue|go|start)\b/.test(t)) return 'play';
  return null;
}
