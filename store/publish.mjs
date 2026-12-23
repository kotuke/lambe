// Отправляет расширение в Chrome Web Store.
// node store/publish.mjs           — загрузить новую версию и отправить на проверку
// node store/publish.mjs --status  — только показать, что сейчас в магазине
// node store/publish.mjs --replace — снять с проверки прошлую версию и отправить новую
// Адреса берутся из store/account.json: { "publisherId", "itemId", "serviceAccount" }.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contents, pack } from './pack.mjs';

const versionOf = (revision) => revision?.distributionChannels?.[0]?.crxVersion;

/** Версия в манифесте растёт с каждым выпуском приложения, поэтому сама по себе изменением не считается. */
export function sameExtension(before, now) {
  const plain = (files) => JSON.stringify([...files].sort(([a], [b]) => a < b ? -1 : 1).map(([name, body]) =>
    [name, name === 'manifest.json' ? { ...JSON.parse(body), version: '' } : body.toString('base64')]));
  return plain(before) === plain(now);
}

export async function publish({ call, zip, version, unchangedSince, replace = false, statusOnly = false, pause = 3000, log = console.log }) {
  const status = await call('GET', 'fetchStatus');
  const live = versionOf(status.publishedItemRevisionStatus);
  const sent = status.submittedItemRevisionStatus;
  log(`В магазине: ${live ?? 'ещё не опубликовано'}${sent ? `, отправлена ${versionOf(sent)} (${sent.state})` : ''}`);
  if (status.takenDown) throw new Error('Google снял расширение с публикации. Причина — в Developer Dashboard.');
  if (status.warned) log('Google прислал предупреждение о нарушении. Подробности — в Developer Dashboard.');
  if (statusOnly) return 'status';

  // Первую версию отправляют вручную, и API о её проверке не сообщает. Новая загрузка могла бы эту проверку сбить.
  if (!live && !sent) return log('Первая версия ещё не опубликована. Когда Google её одобрит, запустите выпуск ещё раз.'), 'first';

  if (live === version) return log('Эта версия уже опубликована.'), 'published';
  const waiting = sent && ['PENDING_REVIEW', 'STAGED'].includes(sent.state);
  if (waiting && versionOf(sent) === version) return log('Эта версия уже отправлена на проверку.'), 'pending';
  if (!waiting && live && unchangedSince(live)) return log(`Расширение не менялось с версии ${live}, отправлять нечего.`), 'unchanged';
  if (waiting && !replace) {
    throw new Error(`Версия ${versionOf(sent)} ещё не вышла. Дождитесь её или запустите с --replace: проверка начнётся заново.`);
  }
  if (waiting) await call('POST', 'cancelSubmission');

  let { uploadState } = await call('POST', 'upload', readFileSync(zip));
  for (let i = 0; uploadState === 'IN_PROGRESS' && i < 60; i++) {
    await new Promise((done) => setTimeout(done, pause));
    uploadState = (await call('GET', 'fetchStatus')).lastAsyncUploadState;
  }
  if (uploadState !== 'SUCCEEDED') throw new Error(`Пакет не загрузился: ${uploadState}`);

  const { state, warningInfo } = await call('POST', 'publish', {});
  for (const { reason, description } of warningInfo?.warnings ?? []) log(`Предупреждение: ${description ?? reason}`);
  log(`Версия ${version} отправлена: ${state}. После одобрения она опубликуется сама.`);
  return 'sent';
}

export function connect({ publisherId, itemId }, token, origin = 'https://chromewebstore.googleapis.com') {
  return async (method, action, body) => {
    const path = `v2/publishers/${publisherId}/items/${itemId}:${action}`;
    const binary = Buffer.isBuffer(body);
    const response = await fetch(`${origin}/${binary ? 'upload/' : ''}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': binary ? 'application/zip' : 'application/json' }) },
      body: body && !binary ? JSON.stringify(body) : body,
    });
    const text = await response.text();
    if (response.ok) return text ? JSON.parse(text) : {};
    let reason = text;
    try { reason = JSON.parse(text).error.message; } catch {}
    throw new Error(`Магазин ответил ${response.status} на ${action}: ${reason}`);
  };
}

/** Ключа сервисного аккаунта на диске нет: gcloud выдаёт доступ на час от имени вошедшего пользователя. */
function accessToken({ serviceAccount }) {
  return execFileSync('gcloud', ['auth', 'print-access-token', `--impersonate-service-account=${serviceAccount}`,
    '--scopes=https://www.googleapis.com/auth/chromewebstore'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

if (import.meta.main) {
  try {
    const file = join(import.meta.dirname, 'account.json');
    if (!existsSync(file)) throw new Error('Нет store/account.json. Что в нём должно быть, написано в README.');
    const account = JSON.parse(readFileSync(file, 'utf8'));
    await publish({
      call: connect(account, accessToken(account)),
      ...pack(),
      unchangedSince: (version) => {
        try { return sameExtension(contents(`v${version}`), contents()); } catch { return false; }
      },
      replace: process.argv.includes('--replace'),
      statusOnly: process.argv.includes('--status'),
    });
  } catch (error) {
    console.error(error.stderr?.trim() || error.message);
    process.exit(1);
  }
}
