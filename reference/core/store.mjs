// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/core/store.mjs
// JSON 存储参考实现：读文件 / 原子写文件（先校验，再 tmp → rename）。
// 没有锁、没有审计、没有多写者协调——这些不在本模块里。

import fs from 'node:fs';
import path from 'node:path';
import { validateMemory } from './memory.mjs';

export function loadMemory(filePath, { validate = true } = {}) {
  const full = path.resolve(filePath);
  const raw = fs.readFileSync(full, 'utf8');
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`读取记忆失败（${filePath}）：JSON 解析错误：${err?.message ?? err}`);
  }
  if (validate) {
    const result = validateMemory(data);
    if (!result.ok) throw new Error(`读取记忆失败（${filePath}）：校验失败：${result.errors.join('；')}`);
  }
  return data;
}

export function saveMemory(filePath, memory, { validate = true } = {}) {
  if (validate) {
    const original = validateMemory(memory);
    if (!original.ok) throw new Error(`保存记忆失败：校验不通过：${original.errors.join('；')}`);
  }
  let serialized;
  try {
    serialized = JSON.stringify(memory, null, 2) + '\n';
  } catch (err) {
    throw new Error(`保存记忆失败：无法序列化为 JSON：${err?.message ?? err}`);
  }
  if (typeof serialized !== 'string') throw new Error('保存记忆失败：无法序列化为 JSON');
  if (validate) {
    let roundTripped;
    try {
      roundTripped = JSON.parse(serialized);
    } catch (err) {
      throw new Error(`保存记忆失败：序列化结果不是合法 JSON：${err?.message ?? err}`);
    }
    const result = validateMemory(roundTripped);
    if (!result.ok) throw new Error(`保存记忆失败：序列化后校验不通过：${result.errors.join('；')}`);
  }
  const full = path.resolve(filePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, serialized, 'utf8');
    fs.renameSync(tmp, full);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* 临时文件可能已不存在 */ }
    throw err;
  }
}
