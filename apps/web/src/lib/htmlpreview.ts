// Draws an .html file in an isolated frame (/html-frame on the server has the policy that isolates it). Every new text gets
// a new frame, because scripts cannot be un-run. The old frame stays until the new one is drawn, so typing does not flicker.
import { guardHtml } from './loopguard';

const TYPING_MS = 300;       // wait this long after a change, so half-typed scripts are not run on every key
const SHOWN_MS = 3000;       // a page that is still not drawn by then is shown anyway

type Events = { onStopped: (stopped: boolean) => void; onLink: () => void };

export class HtmlPreview {
  private last: string | null = null;
  private frame: HTMLIFrameElement | null = null;      // the one on screen
  private next: HTMLIFrameElement | null = null;       // the one being drawn
  private nextHtml = '';
  private top = 0;
  private timer = 0;
  private slow = 0;

  constructor(private host: HTMLElement, private events: Events) {
    addEventListener('message', (e) => this.hear(e));
  }

  render(html: string, scripts: boolean) {
    const key = (scripts ? '1' : '0') + html;
    if (key === this.last) return;
    const first = this.last === null || key[0] !== this.last[0];
    this.last = key;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.draw(html, scripts), first ? 0 : TYPING_MS);
  }

  /** Removes the page, which also ends its scripts. */
  clear() {
    clearTimeout(this.timer); clearTimeout(this.slow);
    this.frame?.remove(); this.next?.remove();
    this.frame = this.next = this.last = null;
    this.top = 0;
  }

  private draw(html: string, scripts: boolean) {
    this.next?.remove();
    clearTimeout(this.slow);
    const f = document.createElement('iframe');
    f.title = 'Preview';
    f.setAttribute('sandbox', 'allow-scripts allow-forms');
    f.src = scripts ? '/html-frame?js=1' : '/html-frame';
    f.className = 'drawing';
    this.events.onStopped(false);
    this.nextHtml = scripts ? guardHtml(html) : html;
    this.next = f;
    this.host.appendChild(f);
    this.slow = window.setTimeout(() => this.swap(), SHOWN_MS);
  }

  private swap() {
    if (!this.next) return;
    clearTimeout(this.slow);
    this.frame?.remove();
    this.frame = this.next;
    this.next = null;
    this.frame.className = '';
  }

  private hear(e: MessageEvent) {
    const from = e.source;
    if (!from || (from !== this.next?.contentWindow && from !== this.frame?.contentWindow)) return;
    const type = (e.data as { mdh?: unknown } | null)?.mdh;
    if (type === 'ready' && from === this.next?.contentWindow) this.next.contentWindow!.postMessage({ html: this.nextHtml, top: this.top }, '*');
    else if (type === 'shown' && from === this.next?.contentWindow) this.swap();
    else if (type === 'scroll' && from === this.frame?.contentWindow) this.top = Number((e.data as { top?: unknown }).top) || 0;
    else if (type === 'stopped') this.events.onStopped(true);
    else if (type === 'link') this.events.onLink();
  }
}
