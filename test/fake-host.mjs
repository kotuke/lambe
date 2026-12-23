#!/usr/bin/env node
// Подставная программа для проверки в Chrome: тот же обмен, но вместо перевода замена латиницы кириллицей.
const letters = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, [...'абцдефгхижклмнопярстуввхыз'][i]]));
const fake = (text) => text.split(/(<\/?t\d+>|\[\/?\d+\])/).map((part, i) => i % 2 ? part : part.toLowerCase().replace(/[a-z]/g, (c) => letters[c])).join('');
const DELAY = 300;

function handle({ id, action, text }) {
  if (action === 'detect') {
    const russian = (text.match(/[а-яё]/gi) ?? []).length * 2 > (text.match(/\p{L}/gu) ?? []).length;
    return { id, lang: russian ? 'ru' : 'en', model: 'fake' };
  }
  return { id, text: action === 'explain' ? 'Подставное объяснение' : fake(text) };
}

let input = Buffer.alloc(0);
process.stdin.on('data', (part) => {
  input = Buffer.concat([input, part]);
  while (input.length >= 4 && input.length >= 4 + input.readUInt32LE(0)) {
    const end = 4 + input.readUInt32LE(0);
    const reply = Buffer.from(JSON.stringify(handle(JSON.parse(input.subarray(4, end)))));
    input = input.subarray(end);
    const head = Buffer.alloc(4);
    head.writeUInt32LE(reply.length);
    setTimeout(() => process.stdout.write(Buffer.concat([head, reply])), DELAY);
  }
});
process.stdin.on('end', () => process.exit(0));
