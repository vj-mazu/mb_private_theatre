import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MESSAGE_FORMATS, fillMessage } from '../lib/message-formats.ts';

const doc = fs.readFileSync('docs/WHATSAPP_TEMPLATES.md', 'utf8').replace(/\r/g, '');

test('the wording in the code is the wording documented for Meta', () => {
  const documented = [...doc.matchAll(/## \d+\. \w+ \(\d+\)\n```\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.deepEqual(Object.values(MESSAGE_FORMATS).map((f) => f.replace(/\r/g, '')), documented);
});

test('variables are filled by number', () => {
  assert.equal(fillMessage('Hi {{1}}, ticket {{2}}.', ['Priya', 'MB-1']), 'Hi Priya, ticket MB-1.');
});
