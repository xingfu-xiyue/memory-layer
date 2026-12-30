// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LockError, releaseLock, tryAcquireLock, LOCK_OWNER_FILE } from './lock.mjs';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-authority-lock-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('锁：第二个获取失败，释放后可再获取', () => {
  withTempDir((dir) => {
    const lockPath = path.join(dir, 'memory.lock');
    const first = tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 60_000, now: 1000 });
    assert.ok(first);
    assert.equal(first.owner, 'win-main');
    assert.equal(first.expiresAt, 61_000);
    assert.equal(fs.existsSync(path.join(lockPath, LOCK_OWNER_FILE)), true);

    assert.equal(tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 60_000, now: 2000 }), null);
    assert.equal(releaseLock(first), true);
    assert.equal(fs.existsSync(lockPath), false);

    const second = tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 60_000, now: 3000 });
    assert.ok(second);
    assert.notEqual(second.token, first.token);
    assert.equal(releaseLock(second), true);
  });
});

test('锁：未过期不能接管，过期后可以接管；旧 lease 不能释放新锁', () => {
  withTempDir((dir) => {
    const lockPath = path.join(dir, 'memory.lock');
    const first = tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 1000, now: 10_000 });
    assert.ok(first);
    assert.equal(tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 1000, now: 10_999 }), null);

    const second = tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 1000, now: 11_000 });
    assert.ok(second);
    assert.notEqual(second.token, first.token);
    assert.equal(second.expiresAt, 12_000);

    assert.equal(releaseLock(first), false); // 不是自己的锁，不删
    assert.equal(fs.existsSync(lockPath), true);
    assert.equal(tryAcquireLock(lockPath, { owner: 'win-third', ttlMs: 1000, now: 11_500 }), null);
    assert.equal(releaseLock(second), true);
  });
});

test('锁：只有持有者能释放；伪造 token / 不存在的锁都不删除', () => {
  withTempDir((dir) => {
    const lockPath = path.join(dir, 'memory.lock');
    const lease = tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 60_000, now: 1000 });
    assert.ok(lease);
    assert.equal(releaseLock({ lockPath, token: 'not-this-token', owner: 'win-main' }), false);
    assert.equal(fs.existsSync(path.join(lockPath, LOCK_OWNER_FILE)), true);
    assert.equal(tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 60_000, now: 1500 }), null);
    assert.equal(releaseLock(lease), true);
    assert.equal(releaseLock(lease), false); // 已释放：锁不存在，返回 false
  });
});

test('锁：owner.json 损坏或参数非法时 fail-closed', () => {
  withTempDir((dir) => {
    const lockPath = path.join(dir, 'memory.lock');
    fs.mkdirSync(lockPath);
    fs.writeFileSync(path.join(lockPath, LOCK_OWNER_FILE), '{坏 JSON', 'utf8');
    assert.equal(tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 60_000, now: 1000 }), null);

    assert.throws(() => tryAcquireLock(lockPath, { owner: '', ttlMs: 1000, now: 1000 }), LockError);
    assert.throws(() => tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 0, now: 1000 }), LockError);
    assert.throws(() => tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 1000, now: NaN }), LockError);
    assert.throws(() => releaseLock(null), LockError);
  });
});
