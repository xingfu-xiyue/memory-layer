// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_BOUNDARY_MAX_ROWS_PER_BATCH,
  buildNodeBoundaryPrompt,
  groupRowsBySession,
  reviewRows,
  reviewSessionBatch,
  validateSegments,
} from './node-review.mjs';

const MAIN = 'session-main';
const WORK = 'session-work';
const OTHER = 'session-other';

function row(sessionId, userSeq, text = `第${userSeq}句`) {
  return {
    sessionId,
    userSeq,
    replySeq: userSeq,
    at: `2026-01-05T10:0${userSeq}:00Z`,
    user: `${text}（user）`,
    reply: `${text}（reply）`,
  };
}

/** fake model：按塞进来的那批行返回覆盖全批的 segments。 */
function coveringModel(calls = [], transform = null) {
  return async (prompt) => {
    calls.push(prompt);
    const rows = prompt.rows;
    const segments =
      transform && typeof transform === 'function'
        ? transform(rows)
        : [{ seqFrom: rows[0].userSeq, seqTo: rows[rows.length - 1].userSeq, hint: '整段' }];
    return JSON.stringify({ segments });
  };
}

test('分组隔离：按 sessionId 分组，主窗行被过滤，每次模型调用只放一个会话', async () => {
  const rows = [
    row(MAIN, 1),
    row(WORK, 1),
    row(MAIN, 2),
    row(WORK, 2),
    row(OTHER, 1),
    row(WORK, 3),
  ];
  const calls = [];
  const result = await reviewRows({
    rows,
    masterSessionId: MAIN,
    callModel: coveringModel(calls),
    now: 1000,
  });
  assert.equal(calls.length, 2);
  const sessionsCalled = calls.map((c) => c.sessionId).sort();
  assert.deepEqual(sessionsCalled, [OTHER, WORK]);
  for (const call of calls) {
    assert.equal(new Set(call.rows.map((r) => r.sessionId)).size, 1);
    assert.equal(call.sessionId, call.rows[0].sessionId);
    assert.ok(!call.rows.some((r) => r.sessionId === MAIN));
    assert.ok(call.user.includes(call.sessionId));
    assert.ok(call.system.includes('全量'));
  }
  assert.equal(result.skippedMasterRows, 2);
  assert.equal(result.modelCalls, 2);
  assert.equal(result.fallbacks, 0);
  assert.equal(result.nodes.length, 2);
  for (const node of result.nodes) {
    assert.equal(node.source, 'model');
    assert.equal(node.state, 'pending');
    assert.ok(node.sessionId === WORK || node.sessionId === OTHER);
    assert.ok(!('what' in node));
    assert.ok(!('feel' in node));
    assert.ok(!('memory' in node));
  }
  const workNode = result.nodes.find((n) => n.sessionId === WORK);
  assert.equal(workNode.seqFrom, 1);
  assert.equal(workNode.seqTo, 3);
  assert.equal(workNode.hint, '整段');
});

test('连续覆盖通过：相邻两段 → 两条 model 节点，hint 走归一化，不是记忆', async () => {
  const rows = [row(WORK, 1), row(WORK, 2), row(WORK, 3), row(WORK, 4)];
  const calls = [];
  const result = await reviewRows({
    rows,
    masterSessionId: MAIN,
    callModel: coveringModel(calls, () => [
      { seqFrom: 1, seqTo: 2, hint: '  先定周五发周报  ', what: '不该进节点', feel: '也不该' },
      { seqFrom: 3, seqTo: 4, hint: '字'.repeat(100) },
    ]),
    now: Date.parse('2026-01-05T10:00:00Z'),
  });
  assert.equal(result.fallbacks, 0);
  assert.equal(result.nodes.length, 2);
  assert.deepEqual(
    result.nodes.map((n) => [n.seqFrom, n.seqTo, n.source, n.sessionId]),
    [
      [1, 2, 'model', WORK],
      [3, 4, 'model', WORK],
    ]
  );
  assert.equal(result.nodes[0].hint, '先定周五发周报');
  assert.equal(Array.from(result.nodes[1].hint).length, 80);
  for (const node of result.nodes) {
    assert.deepEqual(Object.keys(node).sort(), [
      'createdAt',
      'decidedAt',
      'hint',
      'id',
      'notifiedAt',
      'seqFrom',
      'seqTo',
      'sessionId',
      'source',
      'state',
    ]);
  }
  assert.equal(result.nodes[0].createdAt, '2026-01-05T10:00:00.000Z');
});

test('整批 fallback：缺一段、重叠、乱序、序列号错、坏 JSON、截断、模型抛错', async () => {
  const rows = [row(WORK, 1), row(WORK, 2), row(WORK, 3), row(WORK, 4)];
  const cases = [
    ['缺一段（没到末行）', [{ seqFrom: 1, seqTo: 2, hint: 'a' }]],
    ['缺口', [{ seqFrom: 1, seqTo: 1, hint: 'a' }, { seqFrom: 3, seqTo: 4, hint: 'b' }]],
    ['重叠', [{ seqFrom: 1, seqTo: 2, hint: 'a' }, { seqFrom: 2, seqTo: 4, hint: 'b' }]],
    ['乱序', [{ seqFrom: 3, seqTo: 4, hint: 'b' }, { seqFrom: 1, seqTo: 2, hint: 'a' }]],
    ['序列号越界', [{ seqFrom: 1, seqTo: 2, hint: 'a' }, { seqFrom: 3, seqTo: 99, hint: 'b' }]],
    ['不存在于本批的 seq', [{ seqFrom: 1, seqTo: 2, hint: 'a' }, { seqFrom: 3, seqTo: 5, hint: 'b' }]],
    ['seqFrom > seqTo', [{ seqFrom: 2, seqTo: 1, hint: 'a' }]],
    ['缺 segments', null],
  ];
  for (const [label, segments] of cases) {
    const calls = [];
    const result = await reviewRows({
      rows,
      masterSessionId: MAIN,
      callModel: coveringModel(calls, () => segments ?? []),
      now: 1000,
    });
    assert.equal(calls.length, 1, label);
    assert.equal(result.fallbacks, 1, label);
    assert.equal(result.nodes.length, 1, label);
    const node = result.nodes[0];
    assert.equal(node.source, 'fallback', label);
    assert.equal(node.hint, null, label);
    assert.equal(node.seqFrom, 1, label);
    assert.equal(node.seqTo, 4, label);
    assert.equal(node.sessionId, WORK, label);
  }

  // 坏 JSON / 截断：模型输出不是合法完整 JSON → 整批 fallback。
  for (const output of ['not json', '{"segments":[{"seqFrom":1,"seqTo":2', 123]) {
    const result = await reviewSessionBatch({
      sessionId: WORK,
      rows,
      callModel: async () => output,
      now: 1000,
    });
    assert.equal(result.fallback, true);
    assert.equal(result.nodes.length, 1);
    assert.equal(result.nodes[0].source, 'fallback');
    assert.equal(result.nodes[0].seqTo, 4);
  }

  // 模型抛错：同样整批 fallback，交给下一个会话继续。
  const throwResult = await reviewSessionBatch({
    sessionId: WORK,
    rows,
    callModel: async () => {
      throw new Error('model down');
    },
    now: 1000,
  });
  assert.equal(throwResult.fallback, true);
  assert.equal(throwResult.reason, 'model-error');
  assert.equal(throwResult.nodes.length, 1);
  assert.equal(throwResult.nodes[0].source, 'fallback');
});

test('空批 / 全是主窗 / 解析不到主窗：都不调模型', async () => {
  const calls = [];
  const callModel = coveringModel(calls);

  const empty = await reviewRows({ rows: [], masterSessionId: MAIN, callModel });
  assert.equal(empty.modelCalls, 0);
  assert.equal(empty.nodes.length, 0);
  assert.equal(calls.length, 0);

  const onlyMain = await reviewRows({
    rows: [row(MAIN, 1), row(MAIN, 2)],
    masterSessionId: MAIN,
    callModel,
  });
  assert.equal(onlyMain.modelCalls, 0);
  assert.equal(onlyMain.skippedMasterRows, 2);
  assert.equal(onlyMain.nodes.length, 0);
  assert.equal(calls.length, 0);

  for (const master of [undefined, null, '', '   ']) {
    const result = await reviewRows({
      rows: [row(WORK, 1)],
      masterSessionId: master,
      callModel,
    });
    assert.equal(result.reason, 'no-main-session');
    assert.equal(result.modelCalls, 0);
    assert.equal(result.nodes.length, 0);
  }
  assert.equal(calls.length, 0);
});

test('坏行与重复行跳过并计数，按规则清洗后才送模型', async () => {
  const rows = [
    null,
    42,
    { sessionId: WORK, user: '没有 seq' },
    { userSeq: 1, user: '没有 sessionId' },
    { sessionId: WORK, userSeq: -1, user: '负 seq' },
    row(WORK, 1, '第一句'),
    row(WORK, 1, '重复的同一段'),
    row(WORK, 2, '第二句'),
  ];
  const calls = [];
  const result = await reviewRows({
    rows,
    masterSessionId: MAIN,
    callModel: coveringModel(calls),
    now: 1000,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0].rows.map((r) => r.userSeq),
    [1, 2]
  );
  assert.equal(calls[0].rows[0].user, '第一句（user）');
  assert.equal(result.skippedBadRows, 5);
  assert.equal(result.skippedDuplicateRows, 1);
  assert.equal(result.nodes.length, 1);
  assert.equal(result.nodes[0].seqFrom, 1);
  assert.equal(result.nodes[0].seqTo, 2);

  const grouped = groupRowsBySession(rows, { masterSessionId: MAIN });
  assert.equal(grouped.groups.length, 1);
  assert.equal(grouped.groups[0].rows.length, 2);
  assert.deepEqual(grouped.stats, { badRows: 5, duplicateRows: 1, masterRows: 0 });
});

test('每批行数上限：超出的行留到下一拍，这批只送模型和只覆盖前 maxRowsPerBatch 行', async () => {
  const rows = [row(WORK, 1), row(WORK, 2), row(WORK, 3)];
  const calls = [];
  const result = await reviewRows({
    rows,
    masterSessionId: MAIN,
    callModel: coveringModel(calls),
    now: 1000,
    maxRowsPerBatch: 2,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0].rows.map((r) => r.userSeq),
    [1, 2]
  );
  assert.equal(result.truncatedRows, 1);
  assert.equal(result.sessions[0].rowCount, 3);
  assert.equal(result.sessions[0].sentRows, 2);
  assert.equal(result.sessions[0].truncatedRows, 1);
  assert.equal(result.nodes.length, 1);
  assert.equal(result.nodes[0].seqFrom, 1);
  assert.equal(result.nodes[0].seqTo, 2);
  assert.equal(result.nodes[0].source, 'model');
  assert.equal(NODE_BOUNDARY_MAX_ROWS_PER_BATCH, 200);

  // 模型如果按未截断的 3 行来分段，seq 3 不在本批 → out-of-range → 整批 fallback。
  const bad = await reviewRows({
    rows,
    masterSessionId: MAIN,
    callModel: async () =>
      JSON.stringify({
        segments: [
          { seqFrom: 1, seqTo: 2, hint: 'a' },
          { seqFrom: 3, seqTo: 3, hint: 'b' },
        ],
      }),
    now: 1000,
    maxRowsPerBatch: 2,
  });
  assert.equal(bad.fallbacks, 1);
  assert.equal(bad.nodes[0].source, 'fallback');
  assert.equal(bad.nodes[0].seqTo, 2);
});

test('validateSegments 与 prompt 构造是纯函数，可单独测', () => {
  const rows = [row(WORK, 1), row(WORK, 2), row(WORK, 3)];
  assert.equal(validateSegments({ segments: [{ seqFrom: 1, seqTo: 3, hint: '整段' }] }, rows).ok, true);
  assert.equal(validateSegments('```json\n{"segments":[{"seqFrom":1,"seqTo":2,"hint":"a"},{"seqFrom":3,"seqTo":3,"hint":"b"}]}\n```', rows).ok, true);
  assert.equal(validateSegments({ segments: [] }, rows).reason, 'bad-segments');
  assert.equal(validateSegments({ segments: [{ seqFrom: 1, seqTo: 2 }] }, rows).reason, 'gap');
  assert.equal(validateSegments({ segments: [{ seqFrom: 1, seqTo: 2 }, { seqFrom: 3, seqTo: 3 }] }, rows).ok, true);
  assert.equal(validateSegments({}, rows).reason, 'bad-segments');
  assert.equal(validateSegments({ segments: [{ seqFrom: 0, seqTo: 3, hint: 'a' }] }, rows).reason, 'out-of-range');

  const prompt = buildNodeBoundaryPrompt({ rows, sessionId: WORK });
  assert.ok(prompt.system.includes('不是记忆'));
  assert.ok(prompt.user.includes('会话：session-work'));
  assert.ok(prompt.user.includes('"seq":1'));
  assert.ok(!prompt.user.includes(MAIN));
});
