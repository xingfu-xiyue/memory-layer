// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recall } from './recall.mjs';

const sample = JSON.parse(
  fs.readFileSync(new URL('../../examples/minimal/memory.json', import.meta.url), 'utf8')
);

test('只召回栈顶：周报命中 c2，不返回旧版', () => {
  const hits = recall(sample, '周报');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].capsule.id, 'c2');
  assert.equal(hits[0].book.id, 'book-weekly-report');
});

test('旧版关键词（周五）不再命中', () => {
  assert.deepEqual(recall(sample, '周五'), []);
});

test('空查询返回空数组', () => {
  assert.deepEqual(recall(sample, '  '), []);
  assert.deepEqual(recall(sample, undefined), []);
});

test('返回副本：改命中结果不影响原 memory', () => {
  const memory = structuredClone(sample);
  const hits = recall(memory, '周报');
  hits[0].capsule.what = '被调用者改了';
  hits[0].book.title = '被调用者改了';
  assert.equal(memory.capsules.find((c) => c.id === 'c2').what, '周报改成周四发送');
  assert.equal(memory.books[0].title, '周报发送时间');
});

test('top 不是 active 时跳过', () => {
  const memory = structuredClone(sample);
  memory.capsules.find((c) => c.id === 'c2').status = 'superseded';
  assert.deepEqual(recall(memory, '周报'), []);
});

test('topK 生效且分数高的在前', () => {
  const memory = {
    schemaVersion: 1,
    books: [
      { id: 'b1', title: 'B1', shelf: '手/x', stack: ['x1'], top: 'x1', links: [] },
      { id: 'b2', title: 'B2', shelf: '手/x', stack: ['x2'], top: 'x2', links: [] },
    ],
    capsules: [
      { id: 'x1', at: '2026-01-01', what: '周报周四发送', status: 'active', nodeState: '未完成', ref: 'a#1', bookId: 'b1' },
      { id: 'x2', at: '2026-01-02', what: '周报', status: 'active', nodeState: '未完成', ref: 'a#2', bookId: 'b2' },
    ],
  };
  const hits = recall(memory, '周报 周四', { topK: 1 });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].capsule.id, 'x1');
  assert.equal(recall(memory, '周报 周四').length, 2);
});

test('中文二元组命中改写与单字；英文按小写匹配', () => {
  const memory = {
    schemaVersion: 1,
    books: [
      { id: 'b-deploy', title: '部署与接口', shelf: '手/craft', stack: ['d1'], top: 'd1', links: [] },
    ],
    capsules: [
      {
        id: 'd1',
        at: '2026-01-10',
        what: '部署用 API 监听 8080 端口',
        status: 'active',
        nodeState: '未完成',
        ref: 'a#1',
        bookId: 'b-deploy',
        tags: ['接口'],
      },
    ],
  };
  assert.equal(recall(memory, '什么时候部署')[0]?.capsule.id, 'd1');
  assert.equal(recall(memory, 'api 端口')[0]?.capsule.id, 'd1');
  assert.equal(recall(memory, '端')[0]?.capsule.id, 'd1');
  assert.deepEqual(recall(memory, '汇报'), []);
});

test('同分排序稳定：at 相等时按 book.id → capsule.id 固定次序', () => {
  const memory = {
    schemaVersion: 1,
    books: [
      { id: 'b-b', title: 'B', shelf: '手/x', stack: ['cb'], top: 'cb', links: [] },
      { id: 'b-a', title: 'A', shelf: '手/x', stack: ['ca'], top: 'ca', links: [] },
    ],
    capsules: [
      { id: 'cb', at: '2026-01-01', what: '周报发送', status: 'active', nodeState: '未完成', ref: 'x#1', bookId: 'b-b' },
      { id: 'ca', at: '2026-01-01', what: '周报发送', status: 'active', nodeState: '未完成', ref: 'x#2', bookId: 'b-a' },
    ],
  };
  const first = recall(memory, '周报').map((h) => h.book.id);
  const second = recall(memory, '周报').map((h) => h.book.id);
  assert.deepEqual(first, ['b-a', 'b-b']);
  assert.deepEqual(second, first);
});

test('maxChars 预算按整条装入，装不下就停，不返回半条', () => {
  const memory = {
    schemaVersion: 1,
    books: [
      { id: 'b-late', title: '晚', shelf: '手/x', stack: ['late'], top: 'late', links: [] },
      { id: 'b-early', title: '早', shelf: '手/x', stack: ['early'], top: 'early', links: [] },
    ],
    capsules: [
      { id: 'late', at: '2026-01-02', what: '周报发送', status: 'active', nodeState: '未完成', ref: 'x#1', bookId: 'b-late' },
      { id: 'early', at: '2026-01-01', what: '周报', status: 'active', nodeState: '未完成', ref: 'x#2', bookId: 'b-early' },
    ],
  };
  const one = recall(memory, '周报', { maxChars: 4 });
  assert.equal(one.length, 1);
  assert.equal(one[0].capsule.id, 'late');
  assert.equal(one[0].capsule.what, '周报发送');
  assert.deepEqual(recall(memory, '周报', { maxChars: 3 }), []);
  assert.deepEqual(recall(memory, '周报', { maxChars: 0 }), []);
  assert.throws(() => recall(memory, '周报', { maxChars: -1 }), /maxChars 必须是非负整数/);
  assert.throws(() => recall(memory, '周报', { maxChars: 1.5 }), /maxChars 必须是非负整数/);
});
