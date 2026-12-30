// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 01 · 创建记忆：没有区 / 架 / 书时，直接新建一本书和它的第一颗胶囊。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, appendCapsule, validateMemory } from '../../reference/core/memory.mjs';
import { saveMemory, loadMemory } from '../../reference/core/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-example-01-'));
try {
  const file = path.join(dir, 'memory.json');
  let memory = emptyMemory();
  memory = appendCapsule(memory, {
    book: { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft' },
    capsule: { id: 'c1', at: '2026-01-08', what: '以后周报改成周五发', ref: 'session-demo#12' },
  });
  memory = appendCapsule(memory, {
    book: { id: 'book-new-zone', title: '新区的第一本书', shelf: '新区域/新架' },
    capsule: { id: 'c2', at: '2026-01-08', what: '新架里的第一条', ref: 'session-demo#13' },
  });
  saveMemory(file, memory);

  const loaded = loadMemory(file);
  const weekly = loaded.books.find((b) => b.id === 'book-weekly');
  const newZone = loaded.books.find((b) => b.id === 'book-new-zone');
  const cap = loaded.capsules.find((c) => c.id === 'c1');
  console.log(`书：${weekly.id}（${weekly.title}）`);
  console.log(`区/架：${weekly.shelf}`);
  console.log(`手区新书 proximity：${weekly.proximity}`);
  console.log(`新区新书 proximity：${newZone.proximity}`);
  console.log(`栈顶：${cap.id}｜${cap.what}`);
  console.log(`状态：${cap.status} / ${cap.nodeState}`);
  console.log(`校验：${validateMemory(loaded).ok ? '通过' : '失败'}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
