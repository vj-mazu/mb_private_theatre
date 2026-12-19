import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamNumber } from '../lib/server/whatsapp.ts';

test('team alerts go to the branch phone shown on the website', async () => {
  process.env.WHATSAPP_ADMIN_NUMBER = '916366230125';
  assert.equal(await teamNumber({ phone: '+91 99029 23656' }), '+91 99029 23656');
  assert.equal(await teamNumber({ phone: '+91 80504 60430' }), '+91 80504 60430');
});

test('no usable branch phone: falls back to WHATSAPP_ADMIN_NUMBER', async () => {
  process.env.WHATSAPP_ADMIN_NUMBER = '916366230125';
  assert.equal(await teamNumber({ phone: '' }), '916366230125');
  assert.equal(await teamNumber({ phone: '123' }), '916366230125');
  assert.equal(await teamNumber(), '916366230125');
});
