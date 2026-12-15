import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test-secret-test-secret-1234';
const { isSequentialRef, ticketKey, ticketKeyOk, ticketPath } = await import('../lib/server/ticket-key.ts');

test('numbered tickets need their private key; old random tickets keep working without one', () => {
  assert.equal(isSequentialRef('MBEC-01'), true);
  assert.equal(isSequentialRef('MBEC-LKDPNC'), false);
  assert.equal(isSequentialRef('MBEC-234567'), false); // a random number made of digits only is still not a counted one
  assert.equal(ticketKeyOk('MBEC-LKDPNC'), true);
  assert.equal(ticketKeyOk('MBEC-02'), false);
  assert.equal(ticketKeyOk('MBEC-02', 'wrong-key'), false);
  assert.equal(ticketKeyOk('MBEC-02', ticketKey('MBEC-02')), true);
  assert.equal(ticketKeyOk('MBEC-03', ticketKey('MBEC-02')), false); // the key of one ticket opens no other
});

test('ticket link carries the key only for counted numbers', () => {
  assert.equal(ticketPath('MBEC-LKDPNC'), '/ticket/MBEC-LKDPNC');
  assert.equal(ticketPath('MBEC-05'), `/ticket/MBEC-05?k=${ticketKey('MBEC-05')}`);
});
