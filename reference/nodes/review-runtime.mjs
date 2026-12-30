// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/nodes/review-runtime.mjs
// 待节点的定时检查与唤醒（tick）。全部外部能力都注入：模块本身不读文件、
// 不碰宿主、不联网；真实宿主把扫描 / 模型 / 队列锁 / 主窗唤醒通道接到回调里。
//
// 一拍顺序（默认 60 分钟一拍、冷却 30 分钟，均可配）：
//   1. 拍间隔未到 → 跳过（not-due）；
//   2. 主窗守卫失败 / 缺失 / 抛错 → 跳过（guard-failed），不扫描、不调模型、不唤醒；
//   3. 冷却中 → 跳过（cooldown），不扫描、不调模型、不唤醒；
//   4. scanNewRows() 取非主窗新行；空 → 跳过（no-new-rows），不调模型、不唤醒；
//   5. callModel(rows) 生成待节点；空 → 跳过（no-new-nodes）；抛错 → 跳过（model-error）；
//   6. agent 忙 / 缺失 → 跳过（agent-busy / agent-missing），不 claim、不唤醒；
//   7. 先原子 claim(nodes, { nowMs }) 拿回滚句柄；claim 失败 → 跳过（claim-failed）；
//   8. notify({ sourceKind: 'memory-review', count, ids })：源类型是 memory-review，
//      不是主人消息；失败（抛错 / 返回 false / 返回 {ok:false}）→ 回滚 claim；
//   9. 成功 → 记 lastNotifyAt（冷却起点），返回 notified:true。
//
// 注入依赖：
//   now()                 → 当前毫秒时间（默认 Date.now）
//   scanNewRows()         → Promise | 数组：游标之后的新行（只含非主窗会话；
//                           主窗过滤在 node-review.mjs 里再兜底一次）
//   ensureMainGuard()     → 主窗守卫：true / {ok:true} 通过；false / 空 / {ok:false} / 抛错 = 失败
//   callModel(rows)       → Promise | {nodes} | 数组：生成待节点（通常接 node-review 的 reviewRows）
//   claim(nodes, { nowMs }) → 原子认领；返回 { claimed: true, ids?, rollback?() } 或
//                           { claimed: false, reason? }。rollback 是它的逆操作
//   notify(payload)       → 经宿主的主窗唤醒通道发送；payload = { sourceKind, count, ids }
//   isAgentBusy()         → true / 'busy' / {busy:true} = 忙；'missing' / null / undefined / 没注入
//                           / 抛错 = 缺失（默认不注入 = 缺失，不叫）；false / 'idle' / {busy:false} = 空闲
//   state                 → { lastRunAt, lastNotifyAt }，可传入以便跨重启共享（首次 null）

export const DEFAULT_INTERVAL_MS = 60 * 60 * 1000; // 60 分钟
export const DEFAULT_COOLDOWN_MS = 30 * 60 * 1000; // 30 分钟
export const REVIEW_SOURCE_KIND = 'memory-review';

function toMs(value) {
  const n = typeof value === 'function' ? Number(value()) : Number(value);
  return Number.isFinite(n) ? n : Date.now();
}

function assertDuration(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new TypeError(`createReviewRuntime: ${name} 必须是非负数字（毫秒）`);
  }
  return n;
}

function guardPassed(result) {
  if (result === false || result == null) return false;
  if (typeof result === 'object') {
    // defense-in-depth：调用前必已 await，这里再拦一次未解包的 thenable
    if (typeof result.then === 'function') return false;
    if (result.ok === false) return false;
  }
  return true;
}

function agentState(isAgentBusy) {
  if (typeof isAgentBusy !== 'function') return 'missing';
  let state;
  try {
    state = isAgentBusy();
  } catch {
    return 'missing';
  }
  if (state === 'missing' || state == null) return 'missing';
  if (state === true || state === 'busy') return 'busy';
  if (typeof state === 'object') {
    if (state.missing === true) return 'missing';
    if (state.busy === true) return 'busy';
  }
  return 'idle';
}

/**
 * 创建运行时。`tick()` 一次 = 一拍检查；`state` 暴露 { lastRunAt, lastNotifyAt }。
 * @returns {{tick: () => Promise<object>, state: {lastRunAt: number|null, lastNotifyAt: number|null}}}
 */
export function createReviewRuntime({
  now = Date.now,
  scanNewRows,
  ensureMainGuard,
  callModel,
  claim,
  notify,
  isAgentBusy,
  intervalMs = DEFAULT_INTERVAL_MS,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  state,
} = {}) {
  for (const [name, fn] of [
    ['scanNewRows', scanNewRows],
    ['callModel', callModel],
    ['claim', claim],
    ['notify', notify],
  ]) {
    if (typeof fn !== 'function') {
      throw new TypeError(`createReviewRuntime: ${name} 必须是函数`);
    }
  }
  const interval = assertDuration(intervalMs, 'intervalMs');
  const cooldown = assertDuration(cooldownMs, 'cooldownMs');
  const runtimeState = state && typeof state === 'object' ? state : {};
  if (!('lastRunAt' in runtimeState)) runtimeState.lastRunAt = null;
  if (!('lastNotifyAt' in runtimeState)) runtimeState.lastNotifyAt = null;

  async function tick() {
    const nowMs = toMs(now);
    if (runtimeState.lastRunAt != null && nowMs - runtimeState.lastRunAt < interval) {
      return { notified: false, why: 'not-due' };
    }

    // 主窗守卫：失败 / 缺失 / 抛错都跳过，fail-closed。
    // 守卫可以同步返回，也可以返回 Promise；await 后必须把解析结果赋回
    // guardResult，否则 Promise 对象会被 guardPassed 当成通过（异步 false fail-open）。
    let guardResult;
    try {
      guardResult = typeof ensureMainGuard === 'function' ? ensureMainGuard() : false;
      guardResult = await guardResult;
    } catch {
      guardResult = false;
    }
    if (!guardPassed(guardResult)) return { notified: false, why: 'guard-failed' };

    // 冷却：只挡唤醒，冷却内这一拍什么都不做（不扫描、不调模型）。
    if (runtimeState.lastNotifyAt != null && nowMs - runtimeState.lastNotifyAt < cooldown) {
      return { notified: false, why: 'cooldown' };
    }

    runtimeState.lastRunAt = nowMs;

    let rows;
    try {
      rows = await scanNewRows();
    } catch (error) {
      return { notified: false, why: 'scan-error', error: String(error?.message ?? error) };
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return { notified: false, why: 'no-new-rows' };
    }

    let modelResult;
    try {
      modelResult = await callModel(rows);
    } catch (error) {
      return { notified: false, why: 'model-error', error: String(error?.message ?? error) };
    }
    const candidates = (Array.isArray(modelResult) ? modelResult : modelResult?.nodes ?? []).filter(
      (node) =>
        node &&
        typeof node === 'object' &&
        node.state !== 'processed' &&
        node.state !== 'ignored'
    );
    if (candidates.length === 0) {
      return { notified: false, why: 'no-new-nodes' };
    }

    const agent = agentState(isAgentBusy);
    if (agent === 'missing') return { notified: false, why: 'agent-missing', count: candidates.length };
    if (agent === 'busy') return { notified: false, why: 'agent-busy', count: candidates.length };

    // 先原子 claim 再发送；notify 失败再回滚。
    let claimed;
    try {
      claimed = await claim(candidates, { nowMs });
    } catch (error) {
      return {
        notified: false,
        why: 'claim-failed',
        error: String(error?.message ?? error),
        count: candidates.length,
      };
    }
    if (!claimed || claimed.claimed !== true) {
      return {
        notified: false,
        why: 'claim-failed',
        reason: claimed?.reason ?? null,
        count: candidates.length,
      };
    }
    const ids = Array.isArray(claimed.ids)
      ? claimed.ids.slice()
      : candidates.map((node) => node.id).filter(Boolean);
    const count = ids.length;

    let notifyOk = true;
    let notifyError = null;
    try {
      const ret = await notify({ sourceKind: REVIEW_SOURCE_KIND, count, ids });
      if (ret === false || (ret && typeof ret === 'object' && ret.ok === false)) {
        notifyOk = false;
        notifyError = String(ret?.error ?? 'notify 返回失败');
      }
    } catch (error) {
      notifyOk = false;
      notifyError = String(error?.message ?? error);
    }

    if (!notifyOk) {
      let rolledBack = false;
      let rollbackError = null;
      if (typeof claimed.rollback === 'function') {
        try {
          await claimed.rollback();
          rolledBack = true;
        } catch (error) {
          rollbackError = String(error?.message ?? error);
        }
      } else {
        rollbackError = 'claim 没有提供 rollback';
      }
      return {
        notified: false,
        why: 'notify-failed',
        error: notifyError,
        rolledBack,
        ...(rollbackError ? { rollbackError } : {}),
        count,
      };
    }

    runtimeState.lastNotifyAt = nowMs;
    return {
      notified: true,
      why: 'notified',
      sourceKind: REVIEW_SOURCE_KIND,
      count,
      ids,
    };
  }

  return { tick, state: runtimeState };
}
