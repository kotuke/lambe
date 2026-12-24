// Работает на каждой странице, поэтому только сверяет сайт со списком автоперевода.
// Сайты попадают в список, когда пользователь сам включает переключатель на странице.
(async () => {
  const { autoSites = [] } = await browser.storage.local.get('autoSites');
  if (!autoSites.includes(location.hostname.replace(/^www\./, ''))) return;
  await browser.runtime.sendMessage({ type: 'auto' });
})();
