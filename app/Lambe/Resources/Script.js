const post = (action, model) => webkit.messageHandlers.controller.postMessage(model ? { action, model } : { action });
const gigabytes = (bytes) => (bytes / 1e9).toLocaleString('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Для 12B система с меньшей памятью начнёт выгружать другие программы на диск.
const MEMORY_FOR_12B = 16 * 2 ** 30;

/** Что уже готово и что сделать дальше. */
function summary({ models, enabled, chrome }) {
    const loading = models.some((model) => model.phase);
    const model = models.some((model) => model.installed);
    if (model && enabled) return ['Всё готово', 'Кнопка Lambe на панели браузера переводит страницу. Чтобы узнать, что значит слово, выделите его и нажмите значок с вопросом.'];
    // Добавлено ли расширение в Chrome, приложение узнать не может.
    if (model && chrome.connected) return ['Осталось проверить Chrome', 'Если расширение добавлено, нажмите кнопку Lambe на панели браузера, и страница переведётся. Если нет, добавьте его по шагам ниже.'];
    const browsers = chrome.installed ? 'Safari или Chrome' : 'Safari';
    if (model) return ['Остался один шаг', `Включите Lambe в ${browsers}.`];
    if (loading) return ['Модель скачивается', enabled ? 'Когда она скачается, можно будет переводить.'
        : chrome.connected ? 'Пока добавьте расширение в Chrome по шагам ниже.' : `Пока включите Lambe в ${browsers}.`];
    if (enabled) return ['Остался один шаг', 'Скачайте модель перевода.'];
    if (chrome.connected) return ['Скачайте модель перевода', 'И проверьте, что расширение добавлено в Chrome.'];
    return ['Осталось два шага', `Lambe переводит страницы прямо на Mac, текст не уходит в интернет. Скачайте модель перевода и включите Lambe в ${browsers}.`];
}

/** Не трогает текст, который не изменился: иначе VoiceOver читал бы его заново. */
function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
}

let connected;

function renderChrome(chrome) {
    const show = (id, visible) => { document.getElementById(id).hidden = !visible; };
    const status = document.getElementById('chrome');
    status.classList.toggle('error', Boolean(chrome.error));
    setText(status, chrome.error
        ?? (chrome.connected ? 'Lambe подключена. Добавьте расширение, если его ещё нет.' : chrome.installed ? 'Не подключён.' : 'Не установлен на этом Mac.'));
    const focused = document.activeElement?.id;
    show('chrome-guide', chrome.connected);
    show('chrome-connect', chrome.installed && !chrome.connected);
    show('chrome-disconnect', chrome.connected);
    // Нажатая кнопка скрылась. Без переноса фокуса обход с клавиатуры начался бы сначала.
    if (focused === 'chrome-disconnect' && !chrome.connected) document.getElementById('chrome-connect').focus();
    if (focused === 'chrome-connect' && chrome.connected) document.getElementById('chrome-disconnect').focus();
    // Сразу после подключения шаги нужны, потом только мешают.
    if (connected === false && chrome.connected) document.getElementById('chrome-guide').open = true;
    connected = chrome.connected;
}

let height = 0;

/** Шаги для Chrome и ошибки меняют высоту содержимого, окно подстраивается под неё. */
function fitWindow() {
    const needed = Math.ceil(document.body.getBoundingClientRect().height);
    if (needed === height) return;
    height = needed;
    webkit.messageHandlers.controller.postMessage({ action: 'height', height: String(needed) });
}

function render(state) {
    const [title, next] = summary(state);
    setText(document.getElementById('state'), title);
    setText(document.getElementById('next'), next);
    document.getElementById('version').textContent = `Версия ${state.version}`;
    for (const id of ['login', 'dock', 'updates']) document.getElementById(id).checked = state.app[id];
    const path = state.russian ? 'Настройки\u00a0→\u00a0Расширения' : 'Settings\u00a0→\u00a0Extensions';
    setText(document.getElementById('safari'), state.enabled ? 'Расширение включено.' : `Включите Lambe: ${path}.`);
    document.getElementById('access').hidden = !state.enabled;
    document.getElementById('developer-mode').textContent = state.russian ? '«Режим разработчика»' : 'Developer mode';
    renderChrome(state.chrome);

    const first = !state.models.some((model) => model.installed);
    setText(document.getElementById('d4b'), first ? 'Для начала подойдёт эта.' : 'Подходит для повседневного чтения.');
    const memory = document.getElementById('memory');
    memory.hidden = state.memory >= MEMORY_FOR_12B;
    memory.textContent = `Этот Mac может сильно замедлиться: у него ${Math.round(state.memory / 2 ** 30)} ГБ памяти, а нужно от 16 ГБ.`;
    for (const model of state.models) renderModel(model, state, first);
    fitWindow();
}

function renderModel(model, state, first) {
    const row = document.querySelector(`[data-id="${model.id}"]`);
    const radio = row.querySelector('input');
    radio.hidden = !model.installed;
    // Скрытую кнопку всё ещё выбирал бы щелчок по названию модели.
    radio.disabled = !model.installed;
    radio.checked = model.selected;
    row.querySelector('.size').textContent = model.installed ? `, ${gigabytes(model.size)} ГБ` : '';

    const note = row.querySelector('.note');
    note.classList.toggle('error', Boolean(model.error));
    setText(note, model.error ?? '');

    const loading = model.phase === 'loading';
    row.querySelector('.progress').hidden = !model.phase;
    const progress = row.querySelector('progress');
    if (loading) Object.assign(progress, { max: model.size, value: model.received });
    else progress.removeAttribute('value');
    row.querySelector('.progress span').textContent = loading ? `${gigabytes(model.received)} из ${gigabytes(model.size)} ГБ` : 'Проверяю файл';

    const action = loading ? ['cancel', 'Отменить']
        : model.phase || model.selected ? null
        : model.installed ? ['remove', 'Удалить']
        : ['download', model.resumable ? 'Продолжить' : `Скачать ${gigabytes(model.size)} ГБ`];
    renderAction(row.querySelector('.action'), model, action, {
        name: row.dataset.name,
        disabled: action?.[0] === 'download' && state.busy,
        primary: first && !state.busy && model.id === '4b',
    });
}

function renderAction(box, model, action, { name, disabled, primary }) {
    if (!action) return box.replaceChildren();
    const [command, label] = action;
    // Состояние приходит несколько раз в секунду. Кнопка остаётся прежней, чтобы не терять фокус и нажатие.
    let button = box.firstElementChild;
    if (!button) {
        button = document.createElement('button');
        button.addEventListener('click', () => post(button.dataset.action, model.id));
        box.append(button);
    }
    button.dataset.action = command;
    button.disabled = disabled;
    button.classList.toggle('primary', primary);
    setText(button, label);
    button.ariaLabel = `${label}, ${name}`;
}

for (const button of document.querySelectorAll('[data-post]')) {
    button.addEventListener('click', () => post(button.dataset.post));
}
document.getElementById('chrome-guide').addEventListener('toggle', fitWindow);
for (const radio of document.querySelectorAll('.model input')) {
    radio.addEventListener('change', () => post('select', radio.closest('.model').dataset.id));
}
