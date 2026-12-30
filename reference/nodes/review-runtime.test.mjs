// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { addPendingNodes, emptyPendingDoc } from './pending-nodes.mjs';
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_INTERVAL_MS,
  REVIEW_SOURCE_KIND,
  createReviewRuntime,
} from './review-runtime.mjs';

const T0 = 1_000_000;

function setup(options = {}) {
  const clock = options.clock ?? { value: T0 };
  const events = options.events ?? [];
  const state = options.state ?? { lastRunAt: null, lastNotifyAt: null };
  const nodes = options.nodes ?? [
    { id: 'n1', sessionId: 'session-work', seqFrom: 1, seqTo: 2, state: 'pending' },
  ];
  const deps = {
    now: () => clock.value,
    scanNewRows: async () => {
      events.push('scan');
      return options.rows ?? [{ sessionId: 'session-work', userSeq: 1 }];
    },
    ensureMainGuard: () => {
      events.push('guard');
      return options.guard === undefined ? true : options.guard;
    },
    callModel: async () => {
      events.push('model');
      return { nodes };
    },
    claim: async (candidates, { nowMs } = {}) => {
      events.push('claim');
      return {
        claimed: true,
        ids: candidates.map((n) => n.id),
        rollback: async () => {
          events.push('rollback');
        },
      };
    },
    notify: async () => {
      events.push('notify');
      return true;
    },
    isAgentBusy: () => false,
    intervalMs: DEFAULT_INTERVAL_MS,
    cooldownMs: DEFAULT_COOLDOWN_MS,
    state,
    ...options.deps,
  };
  const runtime = createReviewRuntime(deps);
  return { runtime, clock, events, state, deps };
}

test('默认值：60 分钟一拍、30 分钟冷却、源类型 memory-review', () => {
  assert.equal(DEFAULT_INTERVAL_MS, 60 * 60 * 1000);
  assert.equal(DEFAULT_COOLDOWN_MS, 30 * 60 * 1000);
  assert.equal(REVIEW_SOURCE_KIND, 'memory-review');
});

test('首次 tick：有 new pending → 先 atomic claim 再 notify，源类型 memory-review', async () => {
  const events = [];
  let payload = null;
  const s = setup({
    events,
    deps: {
      notify: async (p) => {
        events.push('notify');
        payload = p;
        return true;
      },
    },
  });

  const ret = await s.runtime.tick();
  assert.equal(ret.notified, true);
  assert.equal(ret.why, 'notified');
  assert.equal(ret.sourceKind, 'memory-review');
  assert.equal(ret.count, 1);
  assert.deepEqual(ret.ids, ['n1']);
  assert.deepEqual(payload, { sourceKind: 'memory-review', count: 1, ids: ['n1'] });
  assert.deepEqual(events, ['guard', 'scan', 'model', 'claim', 'notify']);
  assert.equal(s.state.lastRunAt, T0);
  assert.equal(s.state.lastNotifyAt, T0);
});

test('拍间隔：未到 60 分钟不再扫描、不再唤醒；到点后才再跑', async () => {
  const s = setup();
  assert.equal((await s.runtime.tick()).notified, true);
  const afterFirst = s.events.length;

  s.clock.value += 30 * 60 * 1000;
  const second = await s.runtime.tick();
  assert.equal(second.notified, false);
  assert.equal(second.why, 'not-due');
  assert.equal(s.events.length, afterFirst); // 连守卫和扫描都没跑

  s.clock.value = T0 + 60 * 60 * 1000;
  const third = await s.runtime.tick();
  assert.equal(third.notified, true);
  assert.equal(third.why, 'notified');
});

test('冷却期内二次 tick 不重复唤醒（间隔可配小，冷却 30 分钟）', async () => {
  const s = setup({ deps: { intervalMs: 5 * 60 * 1000 } });
  assert.equal((await s.runtime.tick()).notified, true);
  const afterFirst = s.events.length;

  s.clock.value += 10 * 60 * 1000; // 过了 5 分钟拍间隔，但还在 30 分钟冷却里
  const second = await s.runtime.tick();
  assert.equal(second.notified, false);
  assert.equal(second.why, 'cooldown');
  // 只在守卫上多走一步；不扫描、不调模型、不 claim、不 notify。
  assert.deepEqual(s.events.slice(afterFirst), ['guard']);

  s.clock.value += 21 * 60 * 1000; // 距上次唤醒 31 分钟，冷却结束
  const third = await s.runtime.tick();
  assert.equal(third.notified, true);
});

test('没有新内容不调模型、不叫人：空行 / 空节点都跳过', async () => {
  const emptyRows = setup({ rows: [] });
  const noRows = await emptyRows.runtime.tick();
  assert.equal(noRows.notified, false);
  assert.equal(noRows.why, 'no-new-rows');
  assert.deepEqual(emptyRows.events, ['guard', 'scan']);

  const emptyNodes = setup({ nodes: [] });
  const noNodes = await emptyNodes.runtime.tick();
  assert.equal(noNodes.notified, false);
  assert.equal(noNodes.why, 'no-new-nodes');
  assert.deepEqual(emptyNodes.events, ['guard', 'scan', 'model']);

  const ignoredOnly = setup({ nodes: [{ id: 'n1', state: 'ignored' }] });
  const ignored = await ignoredOnly.runtime.tick();
  assert.equal(ignored.why, 'no-new-nodes');
  assert.ok(!ignoredOnly.events.includes('claim'));
  assert.ok(!ignoredOnly.events.includes('notify'));
});

test('主窗守卫失败 / 抛错跳过，不消耗这一拍；修复后同一时刻可跑', async () => {
  let guardOk = false;
  const s = setup({
    deps: {
      ensureMainGuard: () => {
        s.events.push('guard');
        if (!guardOk) return false;
        return { ok: true };
      },
    },
  });
  const ret = await s.runtime.tick();
  assert.equal(ret.notified, false);
  assert.equal(ret.why, 'guard-failed');
  assert.deepEqual(s.events, ['guard']);
  assert.equal(s.state.lastRunAt, null);
  assert.equal(s.state.lastNotifyAt, null);

  guardOk = true;
  const retry = await s.runtime.tick();
  assert.equal(retry.notified, true);
  assert.equal(s.state.lastRunAt, T0);

  const throwing = setup({
    deps: {
      ensureMainGuard: () => {
        throw new Error('no main window');
      },
    },
  });
  const threw = await throwing.runtime.tick();
  assert.equal(threw.why, 'guard-failed');
  assert.equal(throwing.events.length, 0); // 连扫描都没跑

  const explicitFalse = setup({ deps: { ensureMainGuard: () => ({ ok: false }) } });
  assert.equal((await explicitFalse.runtime.tick()).why, 'guard-failed');
  const missingGuard = setup({ deps: { ensureMainGuard: undefined } });
  assert.equal((await missingGuard.runtime.tick()).why, 'guard-failed');
});

test('异步主窗守卫 fail-closed：Promise<false> / reject 阻止扫描，Promise<true> 正常放行', async () => {
  const asyncFalse = setup({
    deps: {
      ensureMainGuard: async () => {
        asyncFalse.events.push('guard');
        return false;
      },
    },
  });
  const refused = await asyncFalse.runtime.tick();
  assert.equal(refused.notified, false);
  assert.equal(refused.why, 'guard-failed');
  assert.deepEqual(asyncFalse.events, ['guard']); // 不扫描、不调模型
  assert.equal(asyncFalse.state.lastRunAt, null);

  const asyncReject = setup({
    deps: {
      ensureMainGuard: async () => {
        asyncReject.events.push('guard');
        throw new Error('main window offline');
      },
    },
  });
  const threw = await asyncReject.runtime.tick();
  assert.equal(threw.notified, false);
  assert.equal(threw.why, 'guard-failed');
  assert.deepEqual(asyncReject.events, ['guard']);
  assert.equal(asyncReject.state.lastRunAt, null);

  const asyncTrue = setup({ deps: { ensureMainGuard: async () => ({ ok: true }) } });
  const passed = await asyncTrue.runtime.tick();
  assert.equal(passed.notified, true);
  assert.notEqual(asyncTrue.state.lastRunAt, null);
  assert.deepEqual(asyncTrue.events, ['scan', 'model', 'claim', 'notify']);
});

test('agent 忙 / 缺失跳过：不 claim、不唤醒', async () => {
  const busy = setup({ deps: { isAgentBusy: () => true } });
  const busyRet = await busy.runtime.tick();
  assert.equal(busyRet.notified, false);
  assert.equal(busyRet.why, 'agent-busy');
  assert.equal(busyRet.count, 1);
  assert.deepEqual(busy.events, ['guard', 'scan', 'model']);

  const missing = setup({ deps: { isAgentBusy: () => 'missing' } });
  const missingRet = await missing.runtime.tick();
  assert.equal(missingRet.why, 'agent-missing');
  assert.deepEqual(missing.events, ['guard', 'scan', 'model']);

  const noHook = setup({ deps: { isAgentBusy: undefined } });
  assert.equal((await noHook.runtime.tick()).why, 'agent-missing');
  const throwing = setup({
    deps: {
      isAgentBusy: () => {
        throw new Error('agent gone');
      },
    },
  });
  assert.equal((await throwing.runtime.tick()).why, 'agent-missing');

  const shape = setup({ deps: { isAgentBusy: () => ({ busy: true }) } });
  assert.equal((await shape.runtime.tick()).why, 'agent-busy');
});

test('claim 失败：不 notify；claim 抛错也有明确 why', async () => {
  const refused = setup({
    deps: {
      claim: async () => ({ claimed: false, reason: 'no-pending' }),
    },
  });
  const ret = await refused.runtime.tick();
  assert.equal(ret.notified, false);
  assert.equal(ret.why, 'claim-failed');
  assert.equal(ret.reason, 'no-pending');
  assert.ok(!refused.events.includes('notify'));
  assert.equal(refused.state.lastNotifyAt, null);

  const throwing = setup({
    deps: {
      claim: async () => {
        throw new Error('lock timeout');
      },
    },
  });
  const threw = await throwing.runtime.tick();
  assert.equal(threw.why, 'claim-failed');
  assert.ok(threw.error.includes('lock timeout'));
  assert.ok(!throwing.events.includes('notify'));
});

test('notify 失败：回滚 claim 并清掉冷却记账，之后可重试', async () => {
  let notifyFailed = true;
  let rollbackCalls = 0;
  const s = setup({
    deps: {
      intervalMs: 1000,
      claim: async (candidates, { nowMs }) => {
        s.events.push('claim');
        return {
          claimed: true,
          ids: candidates.map((n) => n.id),
          rollback: async () => {
            rollbackCalls += 1;
            s.events.push('rollback');
          },
        };
      },
      notify: async () => {
        s.events.push('notify');
        if (notifyFailed) throw new Error('channel down');
        return true;
      },
    },
  });
  const ret = await s.runtime.tick();
  assert.equal(ret.notified, false);
  assert.equal(ret.why, 'notify-failed');
  assert.equal(ret.rolledBack, true);
  assert.ok(ret.error.includes('channel down'));
  assert.equal(rollbackCalls, 1);
  assert.deepEqual(s.events, ['guard', 'scan', 'model', 'claim', 'notify', 'rollback']);
  assert.equal(s.state.lastNotifyAt, null); // 冷却起点没被写

  notifyFailed = false;
  s.clock.value += 2000; // 过拍间隔；因为 lastNotifyAt 还是 null，不会被冷却挡住
  const retry = await s.runtime.tick();
  assert.equal(retry.notified, true);
  assert.equal(s.state.lastNotifyAt, s.clock.value);
});

test('notify 返回 false 也回滚；claim 没给 rollback 时如实报 rolledBack:false', async () => {
  const returningFalse = setup({
    deps: {
      notify: async () => false,
    },
  });
  const ret = await returningFalse.runtime.tick();
  assert.equal(ret.why, 'notify-failed');
  assert.equal(ret.rolledBack, true);
  assert.deepEqual(returningFalse.events, ['guard', 'scan', 'model', 'claim', 'rollback']);

  const noRollback = setup({
    deps: {
      claim: async () => ({ claimed: true, ids: ['n1'] }),
      notify: async () => {
        throw new Error('down');
      },
    },
  });
  const ret2 = await noRollback.runtime.tick();
  assert.equal(ret2.why, 'notify-failed');
  assert.equal(ret2.rolledBack, false);
  assert.ok(typeof ret2.rollbackError === 'string');
});

test('集成：真实队列 claim（notified）→ notify 失败回滚为 pending，原状态不丢', async () => {
  const doc = emptyPendingDoc();
  let queueLastNotifyAt = null;
  const claim = async (nodes, { nowMs }) => {
    addPendingNodes(doc, nodes, { now: nowMs });
    const targets = doc.nodes.filter((n) => n.state === 'pending');
    if (targets.length === 0) return { claimed: false, reason: 'no-pending' };
    const previous = queueLastNotifyAt;
    const notifiedAt = new Date(nowMs).toISOString();
    for (const node of targets) {
      node.state = 'notified';
      node.notifiedAt = notifiedAt;
    }
    queueLastNotifyAt = notifiedAt;
    return {
      claimed: true,
      ids: targets.map((n) => n.id),
      rollback: async () => {
        for (const node of doc.nodes) {
          if (node.state === 'notified' && node.notifiedAt === notifiedAt) {
            node.state = 'pending';
            node.notifiedAt = null;
          }
        }
        queueLastNotifyAt = previous;
      },
    };
  };
  let statesDuringNotify = null;
  const s = setup({
    deps: {
      claim,
      notify: async () => {
        statesDuringNotify = doc.nodes.map((n) => n.state);
        throw new Error('channel down');
      },
    },
  });
  const ret = await s.runtime.tick();
  assert.deepEqual(statesDuringNotify, ['notified']); // notify 前已经 claim
  assert.equal(ret.why, 'notify-failed');
  assert.deepEqual(
    doc.nodes.map((n) => [n.state, n.notifiedAt]),
    [['pending', null]]
  );
  assert.equal(queueLastNotifyAt, null);
  assert.equal(s.state.lastNotifyAt, null);
});

test('依赖校验：缺必填回调 / 非法时长直接抛 TypeError', () => {
  const base = {
    scanNewRows: async () => [],
    callModel: async () => ({ nodes: [] }),
    claim: async () => ({ claimed: false }),
    notify: async () => true,
  };
  for (const key of ['scanNewRows', 'callModel', 'claim', 'notify']) {
    const missing = { ...base };
    delete missing[key];
    assert.throws(() => createReviewRuntime(missing), TypeError);
  }
  assert.throws(() => createReviewRuntime({ ...base, intervalMs: -1 }), TypeError);
  assert.throws(() => createReviewRuntime({ ...base, cooldownMs: 'abc' }), TypeError);
});
