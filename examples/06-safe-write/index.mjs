// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 06 · 安全写入：写前校验、坏数据不落盘、损坏的目标文件不被覆盖。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, appendCapsule } from '../../reference/core/memory.mjs';
import { saveMemory } from '../../reference/core/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-example-06-'));
try {
  const good = path.join(dir, 'good.json');
  const bad = path.join(dir, 'bad.json');
  const valid = appendCapsule(emptyMemory(), {
    book: { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft' },
    capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12' },
  });
  saveMemory(good, valid);
  const before = fs.readFileSync(good, 'utf8');

  let blocked = false;
  try {
    saveMemory(good, { schemaVersion: 1 });
  } catch {
    blocked = true;
  }
  console.log(`坏数据写入：${blocked ? '拒绝（校验不通过）' : '未拒绝'}`);
  console.log(`失败后原文件未变：${fs.readFileSync(good, 'utf8') === before ? '是' : '否'}`);

  const broken = '{"schemaVersion":1,"books":[';
  fs.writeFileSync(bad, broken, 'utf8');
  let protectedTarget = false;
  try {
    saveMemory(bad, valid);
  } catch {
    protectedTarget = true;
  }
  console.log(`损坏目标保护：${protectedTarget && fs.readFileSync(bad, 'utf8') === broken ? '拒绝覆盖，原文件未变' : '被覆盖'}`);

  saveMemory(good, appendCapsule(valid, {
    book: { id: 'book-weekly' },
    capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18' },
  }));
  console.log('合法写入：成功');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
