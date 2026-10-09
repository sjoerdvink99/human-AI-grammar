// The interpreter's Driver for the live iframe (the target webpage).
import type { Driver } from './interpreter.ts';

export class IframeDriver implements Driver {
  constructor(private iframe: HTMLIFrameElement, private delayMs = 0) {}

  doc(): Document { return this.iframe.contentDocument!; }
  url(): string { return this.iframe.contentWindow?.location.href ?? ''; }

  private waitLoad(timeout = 8000): Promise<void> {
    return new Promise((resolve) => {
      const done = () => { this.iframe.removeEventListener('load', done); clearTimeout(t); setTimeout(resolve, 30); };
      const t = setTimeout(done, timeout);
      this.iframe.addEventListener('load', done);
    });
  }

  private pause(): Promise<void> {
    return new Promise((r) => setTimeout(r, this.delayMs));
  }

  async goto(url: string): Promise<void> {
    const p = this.waitLoad();
    this.iframe.contentWindow!.location.href = url;
    await p;
    await this.pause();
  }

  async click(el: Element): Promise<void> {
    const a = el.closest('a[href]');
    const navigates =
      (a && !(a.getAttribute('href') ?? '').startsWith('#')) ||
      (!!el.closest('form') && (el.tagName === 'BUTTON' ? (el.getAttribute('type') ?? 'submit') === 'submit' : (el as HTMLInputElement).type === 'submit'));
    const p = navigates ? this.waitLoad() : null;
    (el as HTMLElement).click();
    if (p) await p;
    await this.pause();
  }

  async back(): Promise<void> {
    const p = this.waitLoad(3000);
    this.iframe.contentWindow!.history.back();
    await p;
    await this.pause();
  }

  enter(el: Element, text: string): void {
    const input = el as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
