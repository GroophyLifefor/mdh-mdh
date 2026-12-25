// .html files: plain editing, a preview in an isolated frame, scripts only after the person turns them on.
import { expect, test, agent, clickItem, passwordsOf, registerAndCreate, typeInEditor, watchProblems } from './helpers';
import type { Page } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const frame = (page: Page) => page.frameLocator('#preview iframe:not(.drawing)');
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

/** Makes the file, waits until the tree shows it, and opens it. */
async function open(page: Page, content: string, path = 'page.html') {
  const { id } = await registerAndCreate(page);
  const { rw } = await passwordsOf(page, id);
  expect((await agent(page.request, id, rw).post('/files', { path, kind: 'file', content })).status()).toBe(201);
  await page.reload();
  await clickItem(page, path);
  await expect(page.locator('#bar .name')).toHaveText(path);
  return id;
}

test('html and css are drawn, inline pictures work, the text can be edited and is saved', async ({ page }) => {
  await open(page, `<!doctype html><style>h1 { color: rgb(1, 2, 3) }</style><h1>Hello</h1><img src="${PIXEL}" width="9"><svg width="20" height="10"><rect width="20" height="10"/></svg>`);
  await expect(frame(page).locator('h1')).toHaveCSS('color', 'rgb(1, 2, 3)');
  expect(await frame(page).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1);
  await expect(frame(page).locator('svg rect')).toBeVisible();
  await expect(page.locator('#preview .markdown, #preview > :not(iframe)')).toHaveCount(0);      // nothing left of the file before

  await typeInEditor(page, '<h1>Changed</h1>', { replace: true });
  await expect(frame(page).locator('h1')).toHaveText('Changed');
  await expect(page.locator('#status')).toHaveText('Saved');
  await expect(page.locator('#preview iframe')).toHaveCount(1);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('#preview iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.locator('#cm')).toBeHidden();
  await expect(frame(page).locator('h1')).toHaveText('Changed');

  await clickItem(page, 'readme.md');
  await expect(page.locator('#preview h1')).toHaveText('My notes');
  await expect(page.locator('#preview iframe, #run-js')).toHaveCount(0);
});

test('javascript is off until it is turned on, and off again for the next file', async ({ page }) => {
  await open(page, '<p id="a">start</p><button onclick="a.textContent = \'clicked\'">go</button><form onsubmit="event.preventDefault(); a.textContent = \'sent\'"><button>send</button></form><script>a.textContent = "ran"</script>');
  await expect(frame(page).locator('#a')).toHaveText('start');
  await frame(page).getByRole('button', { name: 'go' }).click();
  await expect(frame(page).locator('#a')).toHaveText('start');

  await page.getByRole('button', { name: 'JS off' }).click();
  await expect(frame(page).locator('#a')).toHaveText('ran');
  await frame(page).getByRole('button', { name: 'go' }).click();
  await expect(frame(page).locator('#a')).toHaveText('clicked');
  await frame(page).getByRole('button', { name: 'send' }).click();
  await expect(frame(page).locator('#a')).toHaveText('sent');

  await clickItem(page, 'readme.md');
  await clickItem(page, 'page.html');
  await expect(page.locator('#run-js')).toHaveText('JS off');
  await expect(frame(page).locator('#a')).toHaveText('start');
});

test('a page with scripts on cannot reach the project, the session or any address', async ({ page }) => {
  const problems: string[] = [];
  page.on('dialog', (d) => { problems.push('dialog'); void d.dismiss(); });
  // a real server that counts what arrives (the browser also announces requests that the policy then blocks)
  const arrived: string[] = [];
  const evil = createServer((req, res) => { arrived.push(req.url!); res.setHeader('Access-Control-Allow-Origin', '*'); res.end('x'); });
  await new Promise<void>((ok) => evil.listen(0, '127.0.0.1', ok));
  const EVIL = `http://127.0.0.1:${(evil.address() as AddressInfo).port}`;
  await fetch(`${EVIL}/works`);
  await open(page, `<ul id="out"></ul><img src="${EVIL}/i.png"><link rel="stylesheet" href="${EVIL}/c.css"><script src="${EVIL}/s.js"></script>
<script>
const say = (k, v) => { const li = document.createElement('li'); li.id = k; li.textContent = v; out.append(li); };
const attempt = (k, f) => { try { f(); say(k, 'OPEN'); } catch { say(k, 'blocked'); } };
attempt('cookie', () => document.cookie);
attempt('storage', () => localStorage.length);
attempt('parent', () => parent.document.body);
attempt('top', () => { top.location.href = '${EVIL}/top'; });
fetch('/api/auth/me').then(() => say('api', 'OPEN'), () => say('api', 'blocked'));
fetch('${EVIL}/x').then(() => say('net', 'OPEN'), () => say('net', 'blocked'));
say('popup', window.open('${EVIL}/w') ? 'OPEN' : 'blocked');
alert(1);
</script>`);
  await page.locator('#run-js').click();
  for (const k of ['cookie', 'storage', 'parent', 'top', 'api', 'net', 'popup']) await expect(frame(page).locator(`#${k}`), k).toHaveText('blocked');
  expect(arrived).toEqual(['/works']);
  evil.close();
  expect(problems).toEqual([]);
  expect(page.url()).toContain('/p/');
});

test('an endless loop is stopped and the page says so; the editor keeps working', async ({ page }) => {
  const id = await open(page, '<p id="a">start</p><script>a.textContent = "before"; while (true) {}</script>');
  await page.locator('#run-js').click();
  await expect(page.locator('#status')).toContainText('JS stopped');
  await expect(frame(page).locator('#a')).toHaveText('before');
  await typeInEditor(page, '<p id="a">x</p><script>(async () => { for (let i = 1; ; i++) { a.textContent = i; await new Promise((r) => setTimeout(r, 50)); } })()</script>', { replace: true });
  await expect.poll(async () => Number(await frame(page).locator('#a').textContent()), { timeout: 10_000 }).toBeGreaterThan(30);      // an endless loop that takes breaks is fine
  await expect(page.locator('#status')).not.toContainText('JS stopped');
  expect(id).toBeTruthy();
});

test('links stay in the page: #anchors work, others only say why nothing opens; typing keeps the scroll position', async ({ page }) => {
  await open(page, '<a href="#end">down</a> <a href="https://evil.example/">out</a><div style="height:3000px"></div><p id="end">end</p>');
  await frame(page).getByText('out').click();
  await expect(page.locator('#toast')).toContainText('do not open');
  await frame(page).getByText('down').click();
  await expect(frame(page).locator('#end')).toBeInViewport();
  await typeInEditor(page, ' ');
  await page.waitForTimeout(800);
  await expect(frame(page).locator('#end')).toBeInViewport();
});

test('no policy problems in the project page itself, and the diff of an html file shows lines', async ({ page }) => {
  const problems = watchProblems(page);
  await open(page, '<h1>One</h1>');
  await expect(frame(page).locator('h1')).toHaveText('One');
  expect(problems).toEqual([]);
  await page.goto(page.url().split('?')[0] + '?diff=2&dpath=page.html');
  await expect(page.locator('#diff-view')).toContainText('<h1>One</h1>');
  await expect(page.locator('#diff-view iframe, #diff-view h1')).toHaveCount(0);
});
