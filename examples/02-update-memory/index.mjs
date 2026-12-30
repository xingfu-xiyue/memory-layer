// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 02 · 更新记忆：同一本书再写一版，新胶囊压到栈顶，旧顶保留但被取代。
import { emptyMemory, appendCapsule } from '../../reference/core/memory.mjs';

const book = { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft' };
let memory = emptyMemory();
memory = appendCapsule(memory, {
  book,
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' },
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18' },
});

const bookNow = memory.books[0];
const c1 = memory.capsules.find((c) => c.id === 'c1');
const c2 = memory.capsules.find((c) => c.id === 'c2');
console.log(`第一次：c1｜${c1.status}`);
console.log(`更新后栈：${bookNow.stack.join(' ← ')}｜top = ${bookNow.top}`);
console.log(`旧顶 c1：${c1.status} / ${c1.nodeState}`);
console.log(`新顶 c2：${c2.status} / ${c2.nodeState}`);
