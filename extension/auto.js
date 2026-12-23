// Работает на каждой странице, поэтому только сверяет сайт со списком автоперевода.
// Сайты попадают в список, когда пользователь сам включает переключатель на странице.
(async () => {
  const { autoSites = [] } = await browser.storage.local.get('autoSites');
  if (!autoSites.includes(location.hostname.replace(/^www\./, ''))) return;
  // content.js увидит флаг и отличит автоперевод от нажатия кнопки.
  globalThis.__lambeAuto = true;
  await browser.runtime.sendMessage({ type: 'auto' });
})();
