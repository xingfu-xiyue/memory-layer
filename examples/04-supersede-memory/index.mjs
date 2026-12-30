// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 04 · 记忆替代：连续写三版，旧版都还在栈里，只有栈顶有效。
import { emptyMemory, appendCapsule, getTopCapsule } from '../../reference/core/memory.mjs';

let memory = emptyMemory();
memory = appendCapsule(memory, {
  book: { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft' },
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' },
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' },
  capsule: { id: 'c3', at: '2026-01-16', what: '周报改成周三发送', ref: 'session-demo#24' },
});

const book = memory.books[0];
console.log(`栈：${book.stack.join(' ← ')}`);
console.log(`当前：${book.top}｜${getTopCapsule(memory, book.id).what}`);
for (const id of ['c1', 'c2', 'c3']) {
  const cap = memory.capsules.find((c) => c.id === id);
  console.log(`${id}：${cap.status} / ${cap.nodeState}`);
}
console.log('旧版本仍在栈里：是');
