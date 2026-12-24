// Настоящий Chrome с отдельным временным профилем и расширением: ваш профиль не затрагивается.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
export const real = !!process.argv[2] && process.argv[2] !== 'fake';
export const program = real ? resolve(process.argv[2]) : join(root, 'test/fake-host.mjs');
export const shots = process.argv[3];
export const [WIDTH, HEIGHT, SCALE] = (process.env.SIZE ?? '1200x900x2').split('x').map(Number);
const work = mkdtempSync(join(tmpdir(), 'lambe-chrome-'));
const profile = join(work, 'profile');
const registration = join(profile, 'NativeMessagingHosts/com.kotuke.lambe.json');
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Та же сборка, что в ChromeSetup.swift.
const extension = join(work, 'extension');
cpSync(join(root, 'extension'), extension, { recursive: true });
renameSync(join(extension, 'chrome-manifest.json'), join(extension, 'manifest.json'));
export const expectedID = readFileSync(join(root, 'app/Lambe/ChromeSetup.swift'), 'utf8').match(/extensionID = "(\w+)"/)[1];
export const register = () => {
  mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true });
  writeFileSync(registration, JSON.stringify({ name: 'com.kotuke.lambe', description: 'test', path: program, type: 'stdio', allowed_origins: [`chrome-extension://${expectedID}/`] }));
};
mkdirSync(profile, { recursive: true });

const server = createServer((request, response) => {
  try {
    const body = readFileSync(join(root, SITE, new URL(request.url, 'http://x').pathname));
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const SITE = process.env.SITE ?? 'test';
const HOST = process.env.HOST_NAME ?? '127.0.0.1';
const page = (name) => `http://${HOST}:${server.address().port}/${name}`;

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', `--host-resolver-rules=MAP ${HOST} 127.0.0.1`, 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
export const stop = async (code) => {
  chrome.kill();
  await new Promise((done) => { chrome.once('exit', done); setTimeout(done, 5000); });
  server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(code);
};
process.on('uncaughtException', (error) => { console.log(error); stop(1); });
setTimeout(() => { console.log('Время вышло'); stop(1); }, 150_000).unref();

let last = 0;
const calls = new Map();
let rest = '';
chrome.stdio[4].on('data', (part) => {
  const parts = (rest + part).split('\0');
  rest = parts.pop();
  for (const text of parts) {
    const message = JSON.parse(text);
    if (!message.id) continue;
    const { done, fail } = calls.get(message.id);
    message.error ? fail(new Error(message.error.message)) : done(message.result);
  }
});
export const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
  calls.set(++last, { done, fail });
  chrome.stdio[3].write(JSON.stringify({ id: last, method, params, sessionId }) + '\0');
});

export const { id } = await send('Extensions.loadUnpacked', { path: extension });
const { targetInfos } = await send('Target.getTargets');
const { targetId } = targetInfos.find((target) => target.type === 'page');
const attach = async (target) => (await send('Target.attachToTarget', { targetId: target, flatten: true })).sessionId;
export const tab = await attach(targetId);
await send('Page.enable', {}, tab);
export const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: false }, tab);
await resize(WIDTH, HEIGHT);
/** Светлая или тёмная тема: 'light', 'dark'. */
export const theme = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] }, tab);
/** Сенсорный экран размером с телефон. */
export const phone = async (width, height) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: true }, tab);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true }, tab);
};

export const js = async (expression, session = tab) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
export const worker = async () => {
  const found = (await send('Target.getTargets')).targetInfos.find((target) => target.type === 'service_worker' && target.url.includes(id));
  return found && attach(found.targetId);
};
export const go = async (name) => {
  await send('Page.navigate', { url: page(name) }, tab);
  await sleep(1000);
};
export const click = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, tab);
};
// Настоящее нажатие кнопки на панели Chrome: оно же будит service worker.
const { targetInfos: tabs } = await send('Target.getTargets', { filter: [{ type: 'tab' }] });
export const press = () => send('Extensions.triggerAction', { id, targetId: tabs[0].targetId });
export const picture = async (clip) => (await send('Page.captureScreenshot', clip ? { clip: { ...clip, scale: 1 } } : {}, tab)).data;
export const shot = async (name, clip) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, name + '.png'), Buffer.from(await picture(clip), 'base64'));
};
/** Что сообщает панель: сообщение на экране, а при закрытом меню — название круглой кнопки. */
export const said = async () => {
  const { root: document } = await send('DOM.getDocument', { depth: -1, pierce: true }, tab);
  const find = (node, name) => node.attributes?.some((item) => item.split(' ').includes(name)) ? node : [...node.children ?? [], ...node.shadowRoots ?? []].map((child) => find(child, name)).find(Boolean);
  const host = find(document, 'lambe-toast');
  if (!host) return null;
  const { attributes } = find(host, 'fab');
  return attributes.includes('hidden') ? inside('lambe-toast') : attributes[attributes.indexOf('aria-label') + 1];
};
export const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, tab);
export const key = async (name, code) => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }, tab);
};
/** Рамка узла внутри закрытого Shadow DOM: host — атрибут или id элемента страницы, name — класс или тег внутри него. */
export const frame = async (hostId, name) => {
  const { root: document } = await send('DOM.getDocument', { depth: -1, pierce: true }, tab);
  const find = (node, test) => test(node) ? node : [...node.children ?? [], ...node.shadowRoots ?? []].map((child) => find(child, test)).find(Boolean);
  const has = (value) => (node) => node.nodeName === value.toUpperCase() || node.attributes?.some((item) => item.split(' ').includes(value));
  const { model: { border } } = await send('DOM.getBoxModel', { nodeId: find(find(document, has(hostId)), has(name)).nodeId }, tab);
  return { x: border[0], y: border[1], width: border[2] - border[0], height: border[5] - border[1] };
};
/** Текст закрытого Shadow DOM: скриптам страницы он недоступен, отладчику — да. */
export const inside = async (hostId) => {
  const { root: document } = await send('DOM.getDocument', { depth: -1, pierce: true }, tab);
  const find = (node) => node.attributes?.includes(hostId) ? node : [...node.children ?? [], ...node.shadowRoots ?? []].map(find).find(Boolean);
  const text = (node) => node.nodeName === 'STYLE' || node.attributes?.includes('hidden') ? '' : node.nodeType === 3 ? node.nodeValue + ' '
    : [...node.children ?? [], ...node.shadowRoots ?? []].map(text).join('');
  const host = find(document);
  return host ? text(host).replace(/\s+/g, ' ').trim() : null;
};
export const until = async (test, limit = 60_000) => {
  for (const start = Date.now(); Date.now() - start < limit; await sleep(200)) if (await test()) return true;
  return false;
};
