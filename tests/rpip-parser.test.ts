import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyStakeholders, detectStatusDiff, parseRpipFile } from '../src/lib/rpip-parser.ts';

test('parseRpipFile parses YAML frontmatter, abstract, requires, and links', () => {
  const md = `---
rpip: 88
title: Protocol Development
description: Updated protocol development budget and governance framework.
author: Alice (@alice)
discussions-to: https://dao.rocketpool.net/t/example/1
status: Final
type: Meta
created: 2026-10-26
requires: 37, 84
---

## Abstract

Updates pDAO treasury spending and governance signaling for Saturn and RPL voters.

## Motivation

Details here.
`;
  const rec = parseRpipFile('RPIP-88.md', md);
  assert.ok(rec);
  assert.equal(rec.number, 88);
  assert.equal(rec.status, 'Final');
  assert.equal(rec.type, 'Meta');
  assert.deepEqual(rec.requires, ['RPIP-37', 'RPIP-84']);
  assert.ok(rec.tags.includes('pDAO'));
  assert.ok(rec.tags.includes('RPL'));
  assert.ok(rec.tags.includes('Megapool'));
  assert.equal(rec.url, 'https://rpips.rocketpool.net/RPIPs/RPIP-88');
});

test('detectStatusDiff detects real status transitions and ignores no-op edits', () => {
  const changed = `--- a/RPIPs/RPIP-88.md
+++ b/RPIPs/RPIP-88.md
@@ -6 +6 @@
-status: Draft
+status: Final`;
  assert.deepEqual(detectStatusDiff(changed), { fromStatus: 'Draft', toStatus: 'Final' });

  const created = `+++ b/RPIPs/RPIP-89.md
@@ -0,0 +1,6 @@
+rpip: 89
+status: Draft`;
  assert.deepEqual(detectStatusDiff(created), { fromStatus: null, toStatus: 'Draft' });

  const same = `-status: Draft\n+status: Draft`;
  assert.equal(detectStatusDiff(same), null);
});

test('classifyStakeholders tags domain audiences accurately', () => {
  const tags = classifyStakeholders('rETH withdrawal liquidity and Security Council veto');
  assert.ok(tags.includes('rETH'));
  assert.ok(tags.includes('Security'));
});
