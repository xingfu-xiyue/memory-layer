// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/authority/authority.mjs
// 写入权限（docs/03-记忆.md §3）：
// - 默认一个写者（主窗）：只有 writerId 能写；
// - 应急写权：主窗死机时由主人手动开给指定窗口，限时（≤120 分钟），过期自动失效；
// - 失败一律不通过（fail-closed）：身份缺失 / 时间非法 / 越权时限 → 拒绝或拒发授权。
// 纯状态对象，时间由调用方注入（毫秒时间戳），不依赖真实宿主，不做 IO。

export const EMERGENCY_MAX_MS = 120 * 60 * 1000; // 应急写权硬上限：120 分钟

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isValidNow = (v) => typeof v === 'number' && Number.isFinite(v);

export function createAuthority({ writerId, maxEmergencyMs = EMERGENCY_MAX_MS } = {}) {
  if (!isNonEmptyString(writerId)) {
    throw new Error('authority: writerId 必填（非空字符串）');
  }
  if (!(typeof maxEmergencyMs === 'number' && Number.isFinite(maxEmergencyMs) && maxEmergencyMs > 0)) {
    throw new Error(`authority: maxEmergencyMs 必须是正数（毫秒），收到：${String(maxEmergencyMs)}`);
  }
  if (maxEmergencyMs > EMERGENCY_MAX_MS) {
    throw new Error(
      `authority: maxEmergencyMs=${maxEmergencyMs}ms 超过硬上限 ${EMERGENCY_MAX_MS}ms（120 分钟），不能放宽`
    );
  }

  let grant = null; // { actorId, grantedAt, expiresAt, durationMs, reason }

  return Object.freeze({
    writerId,
    maxEmergencyMs,

    // 授权判定：返回 { allowed, via: 'master'|'emergency'|null, reason }，不抛错。
    // 任何无法确认的情况都按拒绝处理（fail-closed）。
    authorize(actorId, { now = Date.now() } = {}) {
      if (!isValidNow(now)) {
        return { allowed: false, via: null, reason: 'now 不是有限数字（fail-closed）' };
      }
      if (!isNonEmptyString(actorId)) {
        return { allowed: false, via: null, reason: '缺少写者身份（fail-closed）' };
      }
      if (actorId === writerId) {
        return { allowed: true, via: 'master', reason: '默认写者' };
      }
      if (!grant) {
        return { allowed: false, via: null, reason: '不是默认写者，且没有应急写权' };
      }
      if (now >= grant.expiresAt) {
        return { allowed: false, via: null, reason: '应急写权已过期' };
      }
      if (grant.actorId !== actorId) {
        return { allowed: false, via: null, reason: '应急写权未授予该窗口' };
      }
      return { allowed: true, via: 'emergency', reason: '应急写权有效' };
    },

    // 主人手动开应急写权：限时正整数毫秒、不得超过 maxEmergencyMs（默认且最高 120 分钟）。
    // 非法输入或越权时限 → 抛错、不产生授权（fail-closed）。
    grantEmergency({ actorId, durationMs, now = Date.now(), reason = '' } = {}) {
      if (!isNonEmptyString(actorId)) {
        throw new Error('authority: grantEmergency 需要 actorId（非空字符串）');
      }
      if (!isValidNow(now)) {
        throw new Error('authority: grantEmergency 的 now 必须是有限数字（毫秒时间戳）');
      }
      if (!(typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0)) {
        throw new Error(`authority: durationMs 必须是正数（毫秒），收到：${String(durationMs)}`);
      }
      if (durationMs > maxEmergencyMs) {
        throw new Error(
          `authority: 应急写权限时 ${durationMs}ms 超过上限 ${maxEmergencyMs}ms（≤120 分钟）`
        );
      }
      grant = {
        actorId,
        grantedAt: now,
        expiresAt: now + durationMs,
        durationMs,
        reason: typeof reason === 'string' ? reason : '',
      };
      return { ...grant };
    },

    // 主人手动收回应急写权（不论之前是否开过）；返回是否确实撤掉了一份授权。
    revokeEmergency() {
      const had = grant !== null;
      grant = null;
      return had;
    },

    // 查看应急写权当前状态；无授权或 now 非法时返回 null（fail-closed）。
    emergencyStatus({ now = Date.now() } = {}) {
      if (!grant || !isValidNow(now)) return null;
      const active = now < grant.expiresAt;
      return {
        actorId: grant.actorId,
        active,
        expiresAt: grant.expiresAt,
        remainingMs: active ? grant.expiresAt - now : 0,
      };
    },
  });
}
