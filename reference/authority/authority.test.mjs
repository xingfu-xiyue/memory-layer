// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthority, EMERGENCY_MAX_MS } from './authority.mjs';

const MINUTE = 60 * 1000;
const NOW = Date.UTC(2026, 0, 2, 3, 0, 0);

test('createAuthority：writerId 必填，maxEmergencyMs 默认且最高 120 分钟', () => {
  assert.throws(() => createAuthority(), /writerId/);
  assert.throws(() => createAuthority({ writerId: 'master', maxEmergencyMs: 0 }), /maxEmergencyMs/);
  assert.throws(
    () => createAuthority({ writerId: 'master', maxEmergencyMs: EMERGENCY_MAX_MS + 1 }),
    /120 分钟/
  );
  assert.equal(EMERGENCY_MAX_MS, 120 * MINUTE);
  const a = createAuthority({ writerId: 'master' });
  assert.equal(a.maxEmergencyMs, EMERGENCY_MAX_MS);
});

test('authorize：写者放行，非写者拒绝', () => {
  const a = createAuthority({ writerId: 'win-main' });
  assert.deepEqual(a.authorize('win-main', { now: NOW }).allowed, true);
  assert.equal(a.authorize('win-main', { now: NOW }).via, 'master');
  assert.equal(a.authorize('win-other', { now: NOW }).allowed, false);
  assert.equal(a.authorize(undefined, { now: NOW }).allowed, false);
});

test('应急写权：限时内放行，到点过期失效，仅对该窗口有效', () => {
  const a = createAuthority({ writerId: 'win-main' });
  const grant = a.grantEmergency({ actorId: 'win-other', durationMs: 10 * MINUTE, now: NOW, reason: '主窗死机' });
  assert.equal(grant.expiresAt, NOW + 10 * MINUTE);

  const inside = a.authorize('win-other', { now: NOW + 10 * MINUTE - 1 });
  assert.equal(inside.allowed, true);
  assert.equal(inside.via, 'emergency');
  const atExpiry = a.authorize('win-other', { now: NOW + 10 * MINUTE });
  assert.equal(atExpiry.allowed, false);
  assert.match(atExpiry.reason, /过期/);
  assert.equal(a.authorize('win-third', { now: NOW + 1 }).allowed, false);
  assert.equal(a.authorize('win-main', { now: NOW + 10 * MINUTE }).allowed, true);
});

test('grantEmergency：超过 120 分钟上限 / 超过自定义上限都拒发', () => {
  const a = createAuthority({ writerId: 'win-main' });
  assert.throws(
    () => a.grantEmergency({ actorId: 'win-other', durationMs: 120 * MINUTE + 1, now: NOW }),
    /超过上限/
  );
  assert.equal(a.authorize('win-other', { now: NOW + 1 }).allowed, false);

  const exact = a.grantEmergency({ actorId: 'win-other', durationMs: 120 * MINUTE, now: NOW });
  assert.equal(exact.expiresAt, NOW + 120 * MINUTE);
  assert.equal(a.authorize('win-other', { now: NOW + 120 * MINUTE - 1 }).allowed, true);
  assert.equal(a.authorize('win-other', { now: NOW + 120 * MINUTE }).allowed, false);

  const b = createAuthority({ writerId: 'win-main', maxEmergencyMs: 5 * MINUTE });
  assert.throws(() => b.grantEmergency({ actorId: 'win-other', durationMs: 6 * MINUTE, now: NOW }), /超过上限/);
  assert.equal(b.grantEmergency({ actorId: 'win-other', durationMs: 5 * MINUTE, now: NOW }).expiresAt, NOW + 5 * MINUTE);
});

test('revokeEmergency 立即失效；emergencyStatus 反映剩余时间', () => {
  const a = createAuthority({ writerId: 'win-main' });
  assert.equal(a.emergencyStatus({ now: NOW }), null);
  a.grantEmergency({ actorId: 'win-other', durationMs: 10 * MINUTE, now: NOW });
  assert.deepEqual(a.emergencyStatus({ now: NOW + MINUTE }), {
    actorId: 'win-other',
    active: true,
    expiresAt: NOW + 10 * MINUTE,
    remainingMs: 9 * MINUTE,
  });
  assert.equal(a.revokeEmergency(), true);
  assert.equal(a.revokeEmergency(), false);
  assert.equal(a.authorize('win-other', { now: NOW + 1 }).allowed, false);
  assert.equal(a.emergencyStatus({ now: NOW }), null);
});

test('fail-closed：时间非法 / 时长非法或缺失一律拒绝或拒发', () => {
  const a = createAuthority({ writerId: 'win-main' });
  assert.equal(a.authorize('win-main', { now: NaN }).allowed, false);
  assert.equal(a.authorize('win-other', { now: Infinity }).allowed, false);
  assert.equal(a.emergencyStatus({ now: NaN }), null);
  for (const bad of [0, -1, NaN, Infinity, '60000', undefined]) {
    assert.throws(
      () => a.grantEmergency({ actorId: 'win-other', durationMs: bad, now: NOW }),
      /durationMs/
    );
  }
  assert.throws(() => a.grantEmergency({ actorId: '', durationMs: MINUTE, now: NOW }), /actorId/);
  assert.throws(() => a.grantEmergency({ actorId: 'win-other', durationMs: MINUTE, now: NaN }), /now/);
  assert.equal(a.emergencyStatus({ now: NOW }), null);
});
