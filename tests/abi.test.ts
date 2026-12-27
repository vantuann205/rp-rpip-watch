import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeAddress,
  decodeAddressArray,
  decodeBool,
  decodeUint256,
  encodeGetAddressCall,
  formatAnnualizedInflation,
  formatParamValue,
  functionSelector,
  keccak256Utf8,
  ROCKET_STORAGE_ADDRESS,
} from '../src/lib/abi.ts';
import { diffPdaoValues, readUrlState, writeUrlState } from '../src/lib/url-state.ts';

test('keccak256 and functionSelector match Ethereum Keccak-256 standard', () => {
  assert.equal(
    keccak256Utf8(''),
    '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
  );
  assert.equal(functionSelector('getAddress(bytes32)'), '0x21f8a721');
  assert.equal(functionSelector('getUint(bytes32)'), '0xbd02d0f5');
});

test('encodeGetAddressCall targets RocketStorage with 36-byte payload', () => {
  const call = encodeGetAddressCall('rocketDAOProtocolSettingsMegapool');
  assert.equal(call.to, ROCKET_STORAGE_ADDRESS);
  assert.equal(call.data.length, 2 + 8 + 64);
});

test('ABI decoders handle uint256, bool, address, and empty/non-empty address arrays', () => {
  assert.equal(decodeUint256('0x' + (42n).toString(16).padStart(64, '0')), 42n);
  assert.equal(decodeBool('0x' + (1n).toString(16).padStart(64, '0')), true);
  assert.equal(decodeBool('0x' + (0n).toString(16).padStart(64, '0')), false);
  const word = '0x' + '0'.repeat(24) + '1d8f8f00cfa6758d7be78336684788fb0ee0fa46';
  assert.equal(decodeAddress(word), ROCKET_STORAGE_ADDRESS.toLowerCase());

  const emptyArr = '0x' + (32n).toString(16).padStart(64, '0') + '0'.repeat(64);
  assert.deepEqual(decodeAddressArray(emptyArr), []);

  const oneAddr =
    '0x' +
    (32n).toString(16).padStart(64, '0') +
    (1n).toString(16).padStart(64, '0') +
    '0'.repeat(24) +
    '67fd03a5095197d1ad1f932bc55e022c420b1153';
  assert.deepEqual(decodeAddressArray(oneAddr), ['0x67fd03a5095197d1ad1f932bc55e022c420b1153']);
});

test('formatParamValue formats Rocket Pool units accurately', () => {
  assert.equal(formatParamValue('140000000000000000', 'percent1e18'), '14%');
  assert.equal(formatParamValue('25000000000000000', 'percent1e18'), '2.5%');
  assert.equal(formatParamValue('50000000000000000', 'eth'), '0.05 ETH');
  assert.equal(formatParamValue('100000000000000000000', 'rpl'), '100 RPL');
  assert.equal(formatParamValue('604800', 'duration'), '1 week');
  assert.equal(formatParamValue('112', 'epochs'), '112 epochs (~11.9h)');
  assert.equal(formatParamValue('1024', 'blocks'), '1,024 blocks (~3.4h)');
  assert.equal(formatParamValue('true', 'bool'), 'Enabled');
  assert.equal(formatAnnualizedInflation(1000133680617113500n), '5.00% / yr');
});

test('diffPdaoValues flags changed values and ignores errors', () => {
  const meta = new Map([
    ['a', { settingPath: 'network.pdao.share', contract: 'network', unit: 'percent1e18' }],
    ['b', { settingPath: 'deposit.enabled', contract: 'deposit', unit: 'bool' }],
  ]);
  const baseline = {
    a: { id: 'a', raw: '0' },
    b: { id: 'b', raw: 'true' },
  };
  const current = {
    a: { id: 'a', raw: '10000000000000000' },
    b: { id: 'b', raw: '', error: 'timeout' },
  };
  const diffs = diffPdaoValues(baseline, current, meta);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].id, 'a');
  assert.equal(diffs[0].previousRaw, '0');
  assert.equal(diffs[0].currentRaw, '10000000000000000');
});

test('URL state round-trips filters cleanly', () => {
  const state = {
    tab: 'rpips' as const,
    status: 'Final',
    tag: 'Megapool',
    ns: 'all',
    q: 'RPIP-59',
    scOnly: true,
    lang: 'vi' as const,
  };
  const qs = writeUrlState(state);
  assert.deepEqual(readUrlState(qs), state);
  assert.equal(writeUrlState({ tab: 'pdao', status: 'all', tag: 'all', ns: 'all', q: '', scOnly: false, lang: 'en' }), '');
});
