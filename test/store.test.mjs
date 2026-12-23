import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { contents } from '../store/pack.mjs';
import { connect, publish, sameExtension } from '../store/publish.mjs';

const revision = (state, crxVersion) => ({ state, distributionChannels: [{ deployPercentage: 100, crxVersion }] });
const folder = mkdtempSync(join(tmpdir(), 'lambe-store-'));
const zip = join(folder, 'p.zip');
writeFileSync(zip, 'PK-пакет');

// Подставной магазин: отвечает как API v2 и записывает, что у него просили.
let calls, status, upload;
const server = createServer(async (request, response) => {
  const body = Buffer.concat(await request.toArray()).toString();
  const action = request.url.split(':').pop();
  calls.push({ action, url: request.url, body, token: request.headers.authorization });
  const reply = { fetchStatus: status, upload: { uploadState: upload }, publish: { state: 'PENDING_REVIEW' }, cancelSubmission: {} }[action];
  if (action === 'upload' && upload === 'IN_PROGRESS') status = { ...status, lastAsyncUploadState: 'SUCCEEDED' };
  if (reply === 403) return response.writeHead(403).end(JSON.stringify({ error: { message: 'нет доступа' } }));
  response.end(JSON.stringify(reply));
});
before(() => new Promise((done) => server.listen(0, '127.0.0.1', done)));
after(() => { server.close(); rmSync(folder, { recursive: true }); });

async function run(options = {}) {
  calls = [];
  upload = options.upload ?? 'SUCCEEDED';
  status = options.status ?? {};
  const call = connect({ publisherId: 'pub', itemId: 'item' }, 'secret', `http://127.0.0.1:${server.address().port}`);
  const result = await publish({ call, zip, version: '0.5.0', unchangedSince: () => false, pause: 1, log() {}, ...options });
  return { result, actions: calls.map(({ action }) => action) };
}
const live = { publishedItemRevisionStatus: revision('PUBLISHED', '0.4.0') };

test('новая версия загружается и уходит на проверку', async () => {
  const { result, actions } = await run({ status: live });
  assert.equal(result, 'sent');
  assert.deepEqual(actions, ['fetchStatus', 'upload', 'publish']);
  assert.equal(calls[1].url, '/upload/v2/publishers/pub/items/item:upload');
  assert.equal(calls[1].body, 'PK-пакет');
  assert.equal(calls[2].url, '/v2/publishers/pub/items/item:publish');
  assert.ok(calls.every(({ token }) => token === 'Bearer secret'));
});

test('долгая загрузка ожидается, неудачная не публикуется', async () => {
  assert.equal((await run({ status: live, upload: 'IN_PROGRESS' })).result, 'sent');
  await assert.rejects(run({ status: live, upload: 'FAILED' }), /не загрузился/);
  assert.ok(!calls.some(({ action }) => action === 'publish'));
});

test('без изменений, уже вышедшее и --status ничего не отправляют', async () => {
  assert.deepEqual(await run({ status: live, unchangedSince: (version) => version === '0.4.0' }), { result: 'unchanged', actions: ['fetchStatus'] });
  assert.deepEqual(await run({ status: live, version: '0.4.0' }), { result: 'published', actions: ['fetchStatus'] });
  assert.deepEqual(await run({ status: live, statusOnly: true }), { result: 'status', actions: ['fetchStatus'] });
});

test('версию на проверке не трогаем без --replace', async () => {
  const pending = { ...live, submittedItemRevisionStatus: revision('PENDING_REVIEW', '0.4.5') };
  await assert.rejects(run({ status: pending }), /ещё не вышла/);
  assert.equal(calls.length, 1);
  assert.deepEqual((await run({ status: pending, replace: true })).actions, ['fetchStatus', 'cancelSubmission', 'upload', 'publish']);
  assert.equal((await run({ status: pending, version: '0.4.5' })).result, 'pending');
});

test('пока первая версия не вышла, магазин не трогаем', async () => {
  assert.deepEqual(await run({ status: {} }), { result: 'first', actions: ['fetchStatus'] });
  assert.deepEqual(await run({ status: {}, replace: true }), { result: 'first', actions: ['fetchStatus'] });
});

test('снятое расширение и отказ в доступе останавливают выпуск', async () => {
  await assert.rejects(run({ status: { ...live, takenDown: true } }), /снял/);
  await assert.rejects(run({ status: 403 }), /403 на fetchStatus: нет доступа/);
});

test('сравнение не замечает версию, но замечает код и разрешения', () => {
  const now = contents();
  const manifest = JSON.parse(now.get('manifest.json'));
  const change = (name, body) => new Map(now).set(name, Buffer.from(body));
  assert.equal(manifest.key, undefined);
  assert.ok(sameExtension(change('manifest.json', JSON.stringify({ ...manifest, version: '9.9.9' })), now));
  assert.ok(!sameExtension(change('manifest.json', JSON.stringify({ ...manifest, permissions: [] })), now));
  assert.ok(!sameExtension(change('content.js', '//'), now));
});
