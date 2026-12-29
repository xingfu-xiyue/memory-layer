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

test('query 不能为空', () => {
  assert.throws(() => recall(sample, '  '), /query 不能为空/);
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
