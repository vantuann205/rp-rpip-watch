import assert from 'node:assert/strict';
import test from 'node:test';
import { checkGuardrail } from '../src/lib/guardrails.ts';

test('checkGuardrail flags real mainnet values sitting outside setSettingUint require()', () => {
  // Observed on mainnet block #26722492: 365 days vs require(10..60 days)
  assert.equal(checkGuardrail('megapool.time.before.dissolve', String(365 * 86400)), 'outside');
  assert.equal(checkGuardrail('megapool.time.before.dissolve', String(28 * 86400)), 'ok');

  // Observed on mainnet block #26722492: constructor default 4 weeks vs require(< 14 days)
  assert.equal(checkGuardrail('security.members.leave.time', String(28 * 86400)), 'outside');
  assert.equal(checkGuardrail('security.members.leave.time', String(13 * 86400)), 'ok');
  assert.equal(checkGuardrail('security.members.leave.time', String(14 * 86400)), 'outside');
});

test('checkGuardrail leaves booleans and unverified rules unchecked', () => {
  assert.equal(checkGuardrail('deposit.enabled', 'true'), 'unchecked');
  assert.equal(checkGuardrail('nonexistent.param', '100'), 'unchecked');
  assert.equal(checkGuardrail('security.upgrade.delay', String(7 * 86400)), 'ok');
  assert.equal(checkGuardrail('auction.lot.duration', '40320'), 'ok');
  assert.equal(checkGuardrail('auction.lot.duration', '7199'), 'outside');
});
