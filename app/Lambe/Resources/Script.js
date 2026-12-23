const post = (action, model) => webkit.messageHandlers.controller.postMessage(model ? { action, model } : { action });
const gigabytes = (bytes) => (bytes / 1e9).toLocaleString('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Для 12B система с меньшей памятью начнёт выгружать другие программы на диск.
const MEMORY_FOR_12B = 16 * 2 ** 30;

const SAFARI = {
    true: 'Расширение включено.',
    false: 'Расширение выключено. Включите Lambe:',
    null: 'Включите Lambe:',
};

function renderChrome({ installed, connected, failed }) {
    const show = (id, visible) => { document.getElementById(id).hidden = !visible; };
    document.getElementById('chrome').textContent =
        failed ? 'Не удалось изменить настройки Chrome. Попробуйте ещё раз.'
        : connected ? 'Подключён.'
        : installed ? 'Не подключён.'
        : 'Не установлен на этом Mac.';
    show('chrome-guide', connected);
    show('chrome-connect', installed && !connected);
    show('chrome-folder', connected);
    show('chrome-disconnect', connected);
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
    document.getElementById('version').textContent = `Версия ${state.version}`;
    document.getElementById('updates').checked = state.updates;
    const path = state.russian ? 'Настройки → Расширения.' : 'Settings → Extensions.';
    document.getElementById('safari').textContent = state.enabled ? SAFARI.true : `${SAFARI[state.enabled]} ${path}`;
    document.getElementById('developer-mode').textContent = state.russian ? '«Режим разработчика»' : 'Developer mode';
    renderChrome(state.chrome);
    for (const model of state.models) {
        const row = document.querySelector(`[data-id="${model.id}"]`);
        const radio = row.querySelector('input');
        radio.disabled = !model.installed;
        radio.checked = model.selected;
        row.classList.toggle('selected', model.selected);
        renderAction(row.querySelector('.action'), model, state);
    }
    fitWindow();
}

function renderAction(box, model, state) {
    const parts = [];
    const text = (value, className = '') => Object.assign(document.createElement('span'), { textContent: value, className });
    const button = (label, action) => {
        const node = Object.assign(document.createElement('button'), { textContent: label });
        node.dataset.action = action;
        node.addEventListener('click', () => post(action, model.id));
        return node;
    };
    if (model.phase) {
        const checking = model.phase === 'checking';
        const progress = document.createElement('progress');
        progress.setAttribute('aria-label', 'Загрузка модели');
        if (!checking) Object.assign(progress, { max: model.size, value: model.received });
        parts.push(progress, text(checking ? 'Проверяю файл' : `${gigabytes(model.received)} из ${gigabytes(model.size)} ГБ`));
        if (!checking) parts.push(button('Отменить', 'cancel'));
    } else if (model.installed) {
        parts.push(text(`${gigabytes(model.size)} ГБ на диске`));
        if (!model.selected) parts.push(button('Удалить', 'remove'));
    } else {
        const load = button(`Скачать ${gigabytes(model.size)} ГБ`, 'download');
        load.disabled = state.busy;
        parts.push(load);
        if (model.error) parts.push(text(model.error, 'error'));
        else if (model.id === '12b' && state.memory < MEMORY_FOR_12B) parts.push(text('Этому Mac может не хватить памяти', 'error'));
    }
    // Состояние приходит несколько раз в секунду: фокус не должен сбрасываться.
    const focused = box.contains(document.activeElement) && document.activeElement.dataset.action;
    box.replaceChildren(...parts);
    if (focused) box.querySelector(`[data-action="${focused}"]`)?.focus();
}

for (const button of document.querySelectorAll('[data-post]')) {
    button.addEventListener('click', () => post(button.dataset.post));
}
document.getElementById('updates').addEventListener('change', ({ target }) => post(target.checked ? 'updates-on' : 'updates-off'));
for (const radio of document.querySelectorAll('.model input')) {
    radio.addEventListener('change', () => post('select', radio.closest('.model').dataset.id));
}
