// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 03 · 召回记忆：只读每本书的栈顶；被取代的旧版本不会被召回。
import { emptyMemory, appendCapsule } from '../../reference/core/memory.mjs';
import { recall } from '../../reference/recall/recall.mjs';

let memory = emptyMemory();
memory = appendCapsule(memory, {
  book: { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft' },
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' },
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18' },
});

const hits = recall(memory, '周报 周四');
console.log(`查询「周报 周四」：${hits.length} 条`);
for (const hit of hits) {
  console.log(`命中：${hit.book.title}（${hit.book.id}）｜${hit.capsule.id}｜${hit.capsule.what}`);
}
const old = recall(memory, '周五');
console.log(`查询「周五」：${old.length} 条（旧版本 c1 不在召回里）`);
