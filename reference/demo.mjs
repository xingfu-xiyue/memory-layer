#!/usr/bin/env node
// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/demo.mjs
// 最小走读：建书 → 加 c1 → 加 c2（旧顶 superseded）→ 只读栈顶召回。
import { emptyMemory, appendCapsule } from './core/memory.mjs';
import { recall } from './recall/recall.mjs';

const book = { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft', proximity: 2 };
let memory = emptyMemory();

memory = appendCapsule(memory, {
  book,
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12', tags: ['周报', '周五'] },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' },
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18', tags: ['周报', '周四'] },
});

const oldTop = memory.capsules.find((c) => c.id === 'c1');
console.log(`栈：${memory.books[0].stack.join(' ← ')}｜top = ${memory.books[0].top}`);
console.log(`旧顶 c1：status=${oldTop.status}｜nodeState=${oldTop.nodeState}`);
for (const hit of recall(memory, '周报')) {
  console.log(`命中：${hit.book.title}（${hit.book.id}）`);
  console.log(`栈顶：${hit.capsule.id}｜${hit.capsule.what}｜${hit.capsule.at}`);
}
