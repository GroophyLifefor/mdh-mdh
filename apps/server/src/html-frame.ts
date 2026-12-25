import type { Express } from 'express';

/** Longest time the scripts of a previewed page may run without a break. */
export const SCRIPT_LIMIT_MS = 1000;

/**
 * Runs inside the preview frame. It asks the project page for the HTML and writes it into this document, so the page is
 * drawn under the policy below. `__mdhTick` is called by every loop (the project page adds the calls, see loopguard.ts):
 * it throws once the scripts have kept the thread busy for too long. A message to ourselves only arrives when the
 * thread is free again, and that starts a new count.
 */
const BOOT = `(() => {
  const tell = (type, extra) => parent.postMessage({ mdh: type, ...extra }, '*');
  const now = performance.now.bind(performance), channel = new MessageChannel();
  let since = 0, stopped = false;
  channel.port1.onmessage = () => { since = 0; };
  Object.defineProperty(window, '__mdhTick', { value: () => {
    if (!since) { since = now(); channel.port2.postMessage(0); return; }
    if (now() - since < ${SCRIPT_LIMIT_MS}) return;
    if (!stopped) { stopped = true; tell('stopped'); }
    throw new Error('Stopped: a loop ran for more than ${SCRIPT_LIMIT_MS} ms');
  } });
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    document.open(); document.write(e.data.html); document.close();
    scrollTo(0, e.data.top);
    addEventListener('scroll', () => tell('scroll', { top: scrollY }), { passive: true });
    addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href]');
      if (!a || e.defaultPrevented || a.getAttribute('href').startsWith('#') || a.protocol === 'javascript:') return;
      e.preventDefault(); tell('link');
    });
    tell('shown');
  }, { once: true });
  tell('ready');
})();`;

/**
 * The policy of a previewed page. "sandbox" without allow-same-origin gives it an origin of its own: no cookies, no
 * storage, no way into the project page. Nothing is loaded from any address; pictures and fonts must be in the file.
 * Without `scripts` only BOOT may run (a file that contains the same text gains nothing by it).
 */
export function framePolicy(scripts: boolean, bootHash: string): string {
  return [
    'sandbox allow-scripts allow-forms',   // allow-forms: "submit" handlers work; form-action still stops the sending
    "default-src 'none'",
    `script-src ${scripts ? "'unsafe-inline'" : bootHash}`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'media-src data: blob:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/** GET /html-frame: the empty page the preview of an .html file is drawn in. "?js=1" lets the file's own scripts run. */
export function mountHtmlFrame(app: Express, hash: (script: string) => string) {
  const bootHash = hash(BOOT);
  app.get('/html-frame', (req, res) => {
    res.removeHeader('X-Frame-Options');   // the site-wide DENY; frame-ancestors above is the rule here
    res.setHeader('Content-Security-Policy', framePolicy(req.query.js === '1', bootHash));
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(`<!doctype html><script>${BOOT}</script>`);
  });
}
