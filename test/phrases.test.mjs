import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/phrases.js';

const { isCode } = globalThis.__lambePhrases;

test('код узнаётся по записи', () => {
  for (const text of ['tools.shell', 'app.blood.', 'post_message', 'lastAuthor', '--json', 'run()', '{ channel, text }', 'execute { code }',
    'search(query)', 'Array(47)', '[{ number: 4127, title: "Crash on startup", … }, …]', 'if (test.exitCode !== 0) {', 'const author = await lastAuthor()',
    'await tools.slack.post_message({ text })', "import { a } from 'b'", 'return done(1);', 'for (const issue of crashes)',
    'return `${crashes.length} crash reports`', 'issue.title.toLowerCase().includes("crash"))']) assert.ok(isCode(text), text);
});

test('обычный текст переводится', () => {
  for (const text of ['execute', 'Save changes', 'model(s)', '(optional)', 'Price (USD)', 'Users (5)', '[edit]', '[1]', 'e.g. this one', 'U.S.', 'and/or',
    'let us know = win', 'import your data (CSV)', 'return policy (30 days)', 'Using useState() in forms', 'one; two', 'way;', 'Q&A', '-based', 'Rock & Roll',
    'for (example)', 'see example.com (in English)', 'You can also use a shorter logical && syntax:', 'When it runs, open { path } or the folder next to it: a => b', 'Call run() and wait => done.', 'AI', 'constant care: a = b']) assert.ok(!isCode(text), text);
});
