// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/authority/lock.mjs
// 文件锁（原子 mkdir）：锁目录存在即锁定，目录内 owner.json 记 owner / token / ttl。
// - 获取：fs.mkdirSync 排他创建，失败（EEXIST）且旧锁未过期 → 返回 null；
// - 过期接管：now >= expiresAt 时把旧锁目录原子 rename 走，核对 token 仍是刚才读到的那份
//   过期锁后删除，再重新获取；owner.json 缺失 / 损坏时按未过期处理（fail-closed，不接管）；
// - 释放：只有 lease.token 与锁内 token 一致才删；先 rename 走再核对一次，不是自己的锁
//   绝不删除（尽量原样放回）。
// 已知边界：POSIX 没有原子的 compare-and-remove，极端并发下接管 / 释放仍有极小竞态窗口；
// 过期接管时不保证互斥（在 rename 与放回/删除之间，可能出现两个持有者短暂并存）。
// 恢复：owner.json 缺失 / 损坏时按持有中处理、不自动接管（fail-closed）；确认持有者已死后，
// 由人检查并删除该锁目录再重试（模块不提供自动强拆）。
// 使用提示：ttlMs 应覆盖最长写入耗时；本模块不自动续租，也不提供 fencing——长写入提交前
// 可再核对一次持有 token。

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const LOCK_OWNER_FILE = 'owner.json';
export const LOCK_TTL_MS = 30_000;

export class LockError extends Error {
  constructor(message, { code = 'LOCK' } = {}) {
    super(message);
    this.name = 'LockError';
    this.code = code;
  }
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isValidNow = (v) => typeof v === 'number' && Number.isFinite(v);
const isPositiveMs = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

function readOwner(lockDir) {
  try {
    const raw = fs.readFileSync(path.join(lockDir, LOCK_OWNER_FILE), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!isNonEmptyString(parsed.token) || !isValidNow(parsed.expiresAt)) return null;
    return parsed;
  } catch {
    return null; // 缺失 / 坏 JSON：读取方按持有中处理，不接管
  }
}

function tempName(lockDir, kind) {
  return `${lockDir}.${kind}-${process.pid}-${randomBytes(4).toString('hex')}`;
}

// 尝试获取锁：成功返回 lease { lockPath, owner, token, expiresAt }；被未过期锁挡住返回 null。
export function tryAcquireLock(lockPath, { owner, ttlMs = LOCK_TTL_MS, now = Date.now() } = {}) {
  if (!isNonEmptyString(lockPath)) throw new LockError('lock: lockPath 必填（非空字符串）');
  if (!isNonEmptyString(owner)) throw new LockError('lock: owner 必填（非空字符串）');
  if (!isPositiveMs(ttlMs)) throw new LockError(`lock: ttlMs 必须是正数（毫秒），收到：${String(ttlMs)}`);
  if (!isValidNow(now)) throw new LockError('lock: now 必须是有限数字（毫秒时间戳）');
  const target = path.resolve(lockPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = randomBytes(8).toString('hex');
    const expiresAt = now + ttlMs;
    try {
      fs.mkdirSync(target);
    } catch (error) {
      if (!error || error.code !== 'EEXIST') {
        throw new LockError(`lock: 创建锁失败 ${target}：${String(error?.message ?? error)}`);
      }
      let old;
      try {
        old = fs.statSync(target);
      } catch (statError) {
        if (statError && statError.code === 'ENOENT') continue;
        throw statError;
      }
      const holder = readOwner(target);
      if (!holder || now < holder.expiresAt) return null; // 持有中或状态不明：不抢
      // 过期：原子 rename 走，核对 token 仍是我们读到的那份旧锁后才删。
      const stale = tempName(target, 'stale');
      try {
        fs.renameSync(target, stale);
      } catch (renameError) {
        if (renameError && renameError.code === 'ENOENT') continue;
        return null;
      }
      const moved = readOwner(stale);
      if (moved && moved.token === holder.token) {
        fs.rmSync(stale, { recursive: true, force: true });
        continue;
      }
      // 期间锁被换成别人的新锁：尽量放回原处，不放回也不删。
      if (!fs.existsSync(target)) {
        try { fs.renameSync(stale, target); } catch { /* 放不回就留在临时名，不删 */ }
      }
      return null;
    }
    const record = {
      owner,
      token,
      pid: process.pid,
      acquiredAt: now,
      expiresAt,
      ttlMs,
    };
    try {
      fs.writeFileSync(path.join(target, LOCK_OWNER_FILE), `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      try { fs.rmSync(target, { recursive: true, force: true }); } catch { /* 清理尽力而为 */ }
      throw new LockError(`lock: 写 owner.json 失败 ${target}：${String(error?.message ?? error)}`);
    }
    return { lockPath: target, owner, token, expiresAt };
  }
  return null;
}

// 释放锁：只有持有者（token 一致）能删。成功返回 true；锁已不在 / 不是自己的返回 false（不删）。
export function releaseLock(lease) {
  if (!lease || typeof lease !== 'object' || !isNonEmptyString(lease.lockPath) || !isNonEmptyString(lease.token)) {
    throw new LockError('lock: releaseLock 需要 lease（含 lockPath / token）');
  }
  const target = path.resolve(lease.lockPath);
  const current = readOwner(target);
  if (!current) return false;
  if (current.token !== lease.token) return false;
  const temp = tempName(target, 'release');
  try {
    fs.renameSync(target, temp);
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    return false;
  }
  const moved = readOwner(temp);
  if (moved && moved.token === lease.token) {
    fs.rmSync(temp, { recursive: true, force: true });
    return true;
  }
  // 移走的不是自己的锁：尽量原样放回，绝不删。
  if (!fs.existsSync(target)) {
    try { fs.renameSync(temp, target); } catch { /* 放不回就留在临时名，不删 */ }
  }
  return false;
}
