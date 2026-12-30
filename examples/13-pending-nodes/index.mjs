// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 13 · 待节点与唤醒：
// 两个会话（主窗 + 非主窗）→ 复查时按 sessionId 分组并过滤主窗 → fake model 找转变点
// → 校验全量连续覆盖 → 生成待节点 → 只写独立的 pending-nodes.json → 定时 tick
// 先 claim 再经 memory-review 通道唤醒一次 → 冷却期内再 tick 不唤醒。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reviewRows } from '../../reference/nodes/node-review.mjs';
import {
  addPendingNodes,
  emptyPendingDoc,
  loadPendingDoc,
  requeuePendingNode,
  savePendingDoc,
} from '../../reference/nodes/pending-nodes.mjs';
import { createReviewRuntime } from '../../reference/nodes/review-runtime.mjs';

const MAIN = 'session-main';
const WORK = 'session-work';
const ROWS = [
  { sessionId: MAIN, userSeq: 1, replySeq: 1, user: '主窗里的一句话', reply: '主窗里的回复' },
  { sessionId: MAIN, userSeq: 2, replySeq: 2, user: '主窗里又一句', reply: '主窗里又回一句' },
  { sessionId: WORK, userSeq: 1, replySeq: 1, user: '先定周五发周报', reply: '好' },
  { sessionId: WORK, userSeq: 2, replySeq: 2, user: '这周先不发了', reply: '行' },
  { sessionId: WORK, userSeq: 3, replySeq: 3, user: '那改成周四发', reply: '记下了' },
  { sessionId: WORK, userSeq: 4, replySeq: 4, user: '别忘了提醒', reply: '好' },
];

// fake model：只按塞进来的那一批行找转变点（一次只收到一个会话）。
async function fakeModel() {
  return JSON.stringify({
    segments: [
      { seqFrom: 1, seqTo: 2, hint: '先定周五发周报，后来想取消' },
      { seqFrom: 3, seqTo: 4, hint: '改成周四发并要提醒' },
    ],
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-example-13-'));
try {
  const pendingFile = path.join(dir, 'pending-nodes.json');
  const T0 = Date.parse('2026-01-05T10:00:00Z');
  let clock = T0;

  // 1. 复查：分组过滤主窗 → fake model 分段 → 校验通过 → 待节点（不落盘）。
  const review = await reviewRows({
    rows: ROWS,
    masterSessionId: MAIN,
    callModel: fakeModel,
    now: T0,
  });
  console.log(`待节点生成：${review.nodes.length} 条（${review.nodes[0].state}）`);
  console.log(`主窗行过滤：${review.skippedMasterRows} 条`);

  // 2. 只写独立的 pending-nodes.json（不碰 memory.json / 书 / 胶囊）。
  const doc = emptyPendingDoc();
  addPendingNodes(doc, review.nodes, { now: T0 });
  savePendingDoc(pendingFile, doc, { now: T0 });
  const initialPending = loadPendingDoc(pendingFile).nodes.filter((n) => n.state === 'pending');
  console.log(`队列初始状态：pending ${initialPending.length}`);

  // 3. runtime：tick 的宿主能力全部注入；这里用内存时钟和本地文件队列。
  let notifyCalls = 0;
  let lastPayload = null;
  const runtime = createReviewRuntime({
    now: () => clock,
    // 真实宿主只返回游标后的非主窗新行；这里为了演示，原样返回，由 node-review 过滤主窗。
    scanNewRows: () => ROWS,
    ensureMainGuard: () => true,
    callModel: (rows) =>
      reviewRows({ rows, masterSessionId: MAIN, callModel: fakeModel, now: clock }),
    claim: async (nodes, { nowMs }) => {
      const current = loadPendingDoc(pendingFile);
      addPendingNodes(current, nodes, { now: nowMs }); // 同 id 已在队列 → 跳过，不重复
      const targets = current.nodes.filter((n) => n.state === 'pending');
      if (targets.length === 0) return { claimed: false, reason: 'no-pending' };
      const previousLastNotifyAt = current.lastNotifyAt;
      const notifiedAt = new Date(nowMs).toISOString();
      for (const node of targets) {
        node.state = 'notified';
        node.notifiedAt = notifiedAt;
      }
      current.lastNotifyAt = notifiedAt;
      savePendingDoc(pendingFile, current, { now: nowMs });
      return {
        claimed: true,
        ids: targets.map((node) => node.id),
        rollback: async () => {
          const back = loadPendingDoc(pendingFile);
          for (const node of back.nodes) {
            if (node.state === 'notified' && node.notifiedAt === notifiedAt) {
              requeuePendingNode(back, node.id);
            }
          }
          if (back.lastNotifyAt === notifiedAt) back.lastNotifyAt = previousLastNotifyAt;
          savePendingDoc(pendingFile, back, { now: nowMs });
        },
      };
    },
    notify: async (payload) => {
      notifyCalls += 1;
      lastPayload = payload;
    },
    isAgentBusy: () => false,
    intervalMs: 5 * 60 * 1000, // 示例把拍间隔配小，方便演示 30 分钟冷却
    cooldownMs: 30 * 60 * 1000,
  });

  // 4. 首次 tick：先 claim（pending → notified）再 notify。
  const first = await runtime.tick();
  console.log(
    first.notified
      ? `首次 tick：唤醒 ${notifyCalls} 次（source=${lastPayload.sourceKind}，${lastPayload.count} 条）`
      : `首次 tick：未唤醒（${first.why}）`
  );

  // 5. 冷却期内再 tick：过了 5 分钟拍间隔，但还在 30 分钟冷却里，不唤醒。
  clock += 10 * 60 * 1000;
  const second = await runtime.tick();
  console.log(`冷却期内再 tick：唤醒 ${second.notified ? 1 : 0} 次（${second.why}）`);

  // 6. 最终队列状态：节点只停在 notified，等主窗看原文后自己标 processed / ignored。
  const after = loadPendingDoc(pendingFile);
  const countState = (state) => after.nodes.filter((n) => n.state === state).length;
  console.log(`队列状态：notified ${countState('notified')}｜pending ${countState('pending')}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
