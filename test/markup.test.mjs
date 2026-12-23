import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/markup.js';

const { serialize, parse } = globalThis.__lambeMarkup;
const link = (id, ...gaps) => ({ id, group: { gaps, elements: [] }, text: '', link: true });
const em = (id, text) => ({ id, group: { gaps: [text], elements: [] }, text: '', link: false });
const code = (id, text) => ({ id, group: null, text, link: false });
const icon = (id) => code(id, '');
const show = (out) => out && out.texts.map((t, i) =>
  t + (out.elements[i] ? `{${out.elements[i].element.id}:${show(out.elements[i])}}` : '')).join('');

test('целые метки раскладываются по элементам, порядок может измениться', () => {
  const group = { gaps: ['See ', ' and ', '.'], elements: [link(1, 'docs'), em(2, 'code')] };
  assert.equal(serialize(group), 'See <t1>docs</t1> and <t2>code</t2>.');
  assert.equal(show(parse('<t2>Код</t2> и <t1>документы</t1>.', group)), '{2:Код} и {1:документы}.');
});

test('значки по краям не отправляются модели и остаются на краях', () => {
  const group = { gaps: ['', ' ', ' Statements', ''], elements: [icon(1), code(2, 'for'), icon(3)] };
  assert.equal(serialize(group), '<t2>for</t2> Statements');
  assert.equal(show(parse('Операторы <t2>for</t2>', group)), '{1:}Операторы {2:for}{3:}');
});

test('код без метки находится по тексту, обратные кавычки убираются', () => {
  const group = { gaps: ['Run ', ' now'], elements: [code(1, 'npm install')] };
  assert.equal(show(parse('Выполните `npm install` сейчас', group)), 'Выполните {1:npm install} сейчас');
  assert.equal(show(parse('Выполните `<t1>npm install</t1>` сейчас', group)), 'Выполните {1:npm install} сейчас');
});

test('потерянная сноска возвращается к концу предложения', () => {
  const group = { gaps: ['It began in Yemen.', ' Then it spread across the world.'], elements: [icon(1)] };
  assert.equal(show(parse('Это началось в Йемене. Затем распространилось по миру.', group)),
    'Это началось в Йемене.{1:} Затем распространилось по миру.');
});

test('потерянное выделение не мешает переводу', () => {
  const group = { gaps: ['It is ', ' a bug'], elements: [em(1, 'not')] };
  assert.match(show(parse('Это не ошибка', group)), /\{1:\}/);
});

test('потерянная ссылка и перепутанные метки — отказ', () => {
  const group = { gaps: ['See ', ' or ', ''], elements: [link(1, 'docs'), link(2, 'the guide')] };
  assert.equal(parse('Смотрите документы или <t2>руководство</t2>', group), null);
  assert.equal(parse('Смотрите <t1>документы <t2>или</t1> руководство</t2>', group), null);
  assert.equal(parse('Смотрите <t1></t1>документы или <t2>руководство</t2>', group), null);
});
