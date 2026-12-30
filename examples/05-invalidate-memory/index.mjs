// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 05 · 记忆失效：旧版本的原文被删后，把钩子标成 invalidated，不再被召回，但记录仍在。
// 注意：栈顶必须是 active；如果要把当前栈顶作废，先写一版承接或删掉整本书。
import { emptyMemory, appendCapsule, validateMemory } from '../../reference/core/memory.mjs';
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

const c1 = memory.capsules.find((c) => c.id === 'c1');
c1.status = 'invalidated';
c1.ref = '（原文已删除）';
console.log(`c1：${c1.status}｜${c1.ref}`);
console.log(`c2（栈顶）：${memory.capsules.find((c) => c.id === 'c2').status}`);
console.log(`校验：${validateMemory(memory).ok ? '通过' : '失败'}`);
const hits = recall(memory, '周五');
console.log(`查询「周五」：${hits.length} 条`);
