// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PENDING_NODES_FILE,
  PENDING_STATES,
  PendingNodesCorruptError,
  addPendingNodes,
  canTransitionState,
  emptyPendingDoc,
  findPendingNode,
  loadPendingDoc,
  markPendingNode,
  normalizeHint,
  pendingNodeId,
  requeuePendingNode,
  savePendingDoc,
  setPendingNodeState,
} from './pending-nodes.mjs';

function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-nodes-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function sampleNode(overrides = {}) {
  return {
    sessionId: 'session-work',
    seqFrom: 1,
    seqTo: 3,
    hint: '先定周五发周报，后来改成周四',
    source: 'model',
    ...overrides,
  };
}

function docWithOne() {
  const doc = emptyPendingDoc();
  addPendingNodes(doc, [sampleNode({ id: 'pn-1' })], { now: 1000 });
  return doc;
}

test('loadPendingDoc：文件不存在时返回空结构', () => {
  withTmp((dir) => {
    const doc = loadPendingDoc(path.join(dir, PENDING_NODES_FILE));
    assert.deepEqual(doc, emptyPendingDoc());
    assert.deepEqual(doc, { v: 1, updatedAt: '', lastNotifyAt: null, nodes: [] });
  });
});

test('读写往返：add → save → load，且不触碰同目录的 memory.json', () => {
  withTmp((dir) => {
    const file = path.join(dir, PENDING_NODES_FILE);
    const memoryFile = path.join(dir, 'memory.json');
    const memoryBefore = '{"schemaVersion":1,"books":[],"capsules":[]}\n';
    fs.writeFileSync(memoryFile, memoryBefore, 'utf8');

    const doc = emptyPendingDoc();
    const { added, skipped } = addPendingNodes(
      doc,
      [
        sampleNode({ id: 'pn-1' }),
        sampleNode({ id: 'pn-2', sessionId: 'session-other', seqFrom: 5, seqTo: 6, hint: '另一会话' }),
      ],
      { now: Date.parse('2026-01-05T10:00:00Z') }
    );
    assert.equal(added.length, 2);
    assert.equal(skipped.length, 0);
    savePendingDoc(file, doc, { now: Date.parse('2026-01-05T10:01:00Z') });

    const loaded = loadPendingDoc(file);
    assert.equal(loaded.v, 1);
    assert.equal(loaded.lastNotifyAt, null);
    assert.equal(loaded.updatedAt, '2026-01-05T10:01:00.000Z');
    assert.equal(loaded.nodes.length, 2);
    assert.deepEqual(loaded.nodes[0], {
      id: 'pn-1',
      sessionId: 'session-work',
      seqFrom: 1,
      seqTo: 3,
      hint: '先定周五发周报，后来改成周四',
      source: 'model',
      state: 'pending',
      createdAt: '2026-01-05T10:00:00.000Z',
      notifiedAt: null,
      decidedAt: null,
    });
    assert.deepEqual(loaded.nodes[1].sessionId, 'session-other');
    assert.equal(fs.readFileSync(memoryFile, 'utf8'), memoryBefore);
  });
});

test('原子写留下有效 JSON，且不残留临时文件', () => {
  withTmp((dir) => {
    const file = path.join(dir, PENDING_NODES_FILE);
    const doc = docWithOne();
    savePendingDoc(file, doc, { now: 1000 });
    savePendingDoc(file, doc, { now: 2000 });

    const raw = fs.readFileSync(file, 'utf8');
    assert.doesNotThrow(() => JSON.parse(raw));
    const parsed = JSON.parse(raw);
    assert.equal(parsed.v, 1);
    assert.equal(parsed.nodes.length, 1);
    assert.deepEqual(
      fs.readdirSync(dir).filter((name) => name.includes('.tmp')),
      []
    );
    assert.deepEqual(loadPendingDoc(file).nodes, parsed.nodes);
  });
});

test('非法状态与非法迁移被拒绝，节点保持不变', () => {
  const doc = docWithOne();
  const before = JSON.stringify(doc.nodes[0]);

  const bad = setPendingNodeState(doc, 'pn-1', 'archived');
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-state');

  const badMark = markPendingNode(doc, 'pn-1', 'notified');
  assert.equal(badMark.ok, false);
  assert.equal(badMark.reason, 'bad-state');

  const missing = setPendingNodeState(doc, 'pn-none', 'notified');
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'not-found');

  assert.equal(JSON.stringify(doc.nodes[0]), before);
  assert.equal(doc.nodes[0].state, 'pending');
});

test('状态机：合法迁移、同态幂等、终态不可逆', () => {
  assert.deepEqual(PENDING_STATES, ['pending', 'notified', 'processed', 'ignored', 'stuck']);
  assert.equal(canTransitionState('pending', 'notified'), true);
  assert.equal(canTransitionState('notified', 'stuck'), true);
  assert.equal(canTransitionState('stuck', 'pending'), true);
  assert.equal(canTransitionState('pending', 'pending'), true);
  assert.equal(canTransitionState('processed', 'ignored'), false);
  assert.equal(canTransitionState('ignored', 'pending'), false);
  assert.equal(canTransitionState('pending', 'archived'), false);

  const doc = docWithOne();
  const notified = setPendingNodeState(doc, 'pn-1', 'notified', { now: 3000 });
  assert.equal(notified.ok, true);
  assert.equal(notified.changed, true);
  assert.equal(doc.nodes[0].notifiedAt, new Date(3000).toISOString());

  const again = setPendingNodeState(doc, 'pn-1', 'notified', { now: 4000 });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(doc.nodes[0].notifiedAt, new Date(3000).toISOString());

  const processed = markPendingNode(doc, 'pn-1', 'processed', {
    now: 5000,
    decidedBy: 'session-main',
  });
  assert.equal(processed.ok, true);
  assert.equal(doc.nodes[0].state, 'processed');
  assert.equal(doc.nodes[0].decidedAt, new Date(5000).toISOString());
  assert.equal(doc.nodes[0].decidedBy, 'session-main');

  // 终态不可逆：processed 不能再改 ignored / pending / stuck。
  for (const next of ['ignored', 'pending', 'stuck']) {
    const ret = setPendingNodeState(doc, 'pn-1', next);
    assert.equal(ret.ok, false);
    assert.equal(ret.reason, 'illegal-transition');
    assert.equal(doc.nodes[0].state, 'processed');
  }

  // stuck → pending 清 notifiedAt / decidedAt 并重新排队。
  const stuckDoc = docWithOne();
  setPendingNodeState(stuckDoc, 'pn-1', 'notified', { now: 3000 });
  setPendingNodeState(stuckDoc, 'pn-1', 'stuck', { now: 4000 });
  const back = setPendingNodeState(stuckDoc, 'pn-1', 'pending', { now: 5000 });
  assert.equal(back.ok, true);
  assert.equal(stuckDoc.nodes[0].state, 'pending');
  assert.equal(stuckDoc.nodes[0].notifiedAt, null);
  assert.equal(stuckDoc.nodes[0].decidedAt, null);
});

test('addPendingNodes：非法节点、重复 id、重叠区间跳过；按 id 查找', () => {
  const doc = docWithOne();
  const result = addPendingNodes(doc, [
    sampleNode({ id: 'pn-1' }), // 同 id
    sampleNode({ id: 'pn-overlap', sessionId: 'session-work', seqFrom: 3, seqTo: 5 }), // 同会话重叠
    sampleNode({ id: 'pn-same-range-other', sessionId: 'session-other', seqFrom: 1, seqTo: 3 }), // 不同会话可以同区间
    sampleNode({ id: 'pn-bad', seqFrom: 5, seqTo: 2 }), // 非法范围
    { id: 'pn-no-session', seqFrom: 1, seqTo: 2 }, // 缺 sessionId
    sampleNode({ id: 'pn-bad-state', state: 'whatever' }), // 非法状态
  ]);
  assert.equal(result.added.length, 1);
  assert.equal(result.added[0].id, 'pn-same-range-other');
  assert.deepEqual(
    result.skipped.map((s) => s.reason),
    ['duplicate', 'overlap', 'invalid', 'invalid', 'invalid']
  );
  assert.equal(findPendingNode(doc, 'pn-same-range-other').sessionId, 'session-other');
  assert.equal(findPendingNode(doc, 'pn-none'), null);
  assert.equal(pendingNodeId({ sessionId: 's', seqFrom: 1, seqTo: 2 }), pendingNodeId({ sessionId: 's', seqFrom: 1, seqTo: 2 }));
  assert.notEqual(pendingNodeId({ sessionId: 's', seqFrom: 1, seqTo: 2 }), pendingNodeId({ sessionId: 's', seqFrom: 1, seqTo: 3 }));
});

test('受控恢复 requeuePendingNode：notified / stuck → pending，终态拒绝', () => {
  const doc = docWithOne();
  setPendingNodeState(doc, 'pn-1', 'notified', { now: 3000 });
  const first = requeuePendingNode(doc, 'pn-1');
  assert.equal(first.ok, true);
  assert.equal(first.changed, true);
  assert.equal(doc.nodes[0].state, 'pending');
  assert.equal(doc.nodes[0].notifiedAt, null);
  assert.equal(requeuePendingNode(doc, 'pn-1').changed, false);

  setPendingNodeState(doc, 'pn-1', 'stuck', { now: 4000 });
  assert.equal(requeuePendingNode(doc, 'pn-1').changed, true);
  assert.equal(doc.nodes[0].state, 'pending');

  markPendingNode(doc, 'pn-1', 'ignored');
  const terminal = requeuePendingNode(doc, 'pn-1');
  assert.equal(terminal.ok, false);
  assert.equal(terminal.reason, 'terminal');
  assert.equal(doc.nodes[0].state, 'ignored');
  assert.equal(requeuePendingNode(doc, 'pn-none').reason, 'not-found');
});

test('损坏文件：load 抛 PendingNodesCorruptError，save 拒绝覆盖原文件', () => {
  withTmp((dir) => {
    const file = path.join(dir, PENDING_NODES_FILE);
    const broken = '{"v":1,"nodes":[';
    fs.writeFileSync(file, broken, 'utf8');

    assert.throws(() => loadPendingDoc(file), PendingNodesCorruptError);
    assert.throws(() => savePendingDoc(file, docWithOne()), /拒绝|未写入|校验/);
    assert.equal(fs.readFileSync(file, 'utf8'), broken);

    // 结构合法但节点状态不合法：同样拒绝。
    const badState = JSON.stringify({ v: 1, updatedAt: '', lastNotifyAt: null, nodes: [{ ...sampleNode(), id: 'pn-x', state: 'weird' }] });
    fs.writeFileSync(file, badState, 'utf8');
    assert.throws(() => loadPendingDoc(file), PendingNodesCorruptError);
    assert.throws(() => savePendingDoc(file, docWithOne()));
    assert.equal(fs.readFileSync(file, 'utf8'), badState);
  });
});

test('normalizeHint：压成一行并截断到 80 个字符', () => {
  assert.equal(normalizeHint('  第一行\n第二行  '), '第一行 第二行');
  assert.equal(normalizeHint('   '), null);
  assert.equal(normalizeHint(null), null);
  const long = '字'.repeat(100);
  assert.equal(Array.from(normalizeHint(long)).length, 80);
});
