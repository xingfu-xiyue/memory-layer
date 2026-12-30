// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/core/store.mjs
// JSON 存储参考实现：读文件 / 原子写文件（先校验，再 tmp → rename）。
// 没有锁、没有审计、没有多写者协调——这些不在本模块里。
// 安全边界：
// - 读：允许 UTF-8 BOM / CRLF；缺 schemaVersion 按旧版 v1 在内存里补上（不写盘）；
//   坏 JSON / 校验失败时只报错，绝不改动原文件。
// - 写：先确认现有文件可读且校验通过；现有文件损坏或版本更高就拒绝覆盖，
//   避免把还能救的数据直接盖掉（{validate:false} 只跳过对待写对象的校验，
//   不跳过目标文件保护）。需要覆盖时由使用者手动备份/移走后重试。

import fs from 'node:fs';
import path from 'node:path';
import { validateMemory, SCHEMA_VERSION } from './memory.mjs';

const stripBom = (raw) => (raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw);

function normalizeLegacyVersion(data) {
  if (
    data !== null &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    data.schemaVersion === undefined
  ) {
    data.schemaVersion = SCHEMA_VERSION;
  }
  return data;
}

export function loadMemory(filePath, { validate = true } = {}) {
  const full = path.resolve(filePath);
  let raw;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (err) {
    throw new Error(
      `读取记忆失败（${filePath}）：无法读取文件（${err?.code ?? err?.message ?? err}）；请确认路径存在且可读`
    );
  }
  let data;
  try {
    data = JSON.parse(stripBom(raw));
  } catch {
    throw new Error(
      `读取记忆失败（${filePath}）：JSON 解析错误；` +
        '请修复 JSON 语法后重试（原文件未被改动；字段约定见 docs/08-数据结构.md）'
    );
  }
  normalizeLegacyVersion(data);
  if (validate) {
    const result = validateMemory(data);
    if (!result.ok) {
      throw new Error(
        `读取记忆失败（${filePath}）：校验失败：${result.errors.join('；')}；` +
          '请按 docs/08-数据结构.md 的字段约束修正后重试（原文件未被改动）'
      );
    }
  }
  return data;
}

function assertWritableTarget(full, filePath) {
  if (!fs.existsSync(full)) return;
  let raw;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (err) {
    throw new Error(`保存记忆失败（${filePath}）：读取现有文件失败（${err?.code ?? err?.message ?? err}）；本次未写入`);
  }
  if (stripBom(raw).trim() === '') return; // 空文件视同尚未填写，可以直接写入
  let parsed;
  try {
    parsed = JSON.parse(stripBom(raw));
  } catch {
    throw new Error(
      `保存记忆失败（${filePath}）：现有文件不是合法 JSON；` +
        '为避免覆盖损坏文件，本次未写入。请先备份并修复或移走它，再重试'
    );
  }
  normalizeLegacyVersion(parsed);
  const result = validateMemory(parsed);
  if (!result.ok) {
    throw new Error(
      `保存记忆失败（${filePath}）：现有文件校验不通过（${result.errors.join('；')}）；` +
        '为避免覆盖旧数据，本次未写入。请先备份并手动修复或移走它，再重试'
    );
  }
}

export function saveMemory(filePath, memory, { validate = true } = {}) {
  if (validate) {
    const original = validateMemory(memory);
    if (!original.ok) {
      throw new Error(
        `保存记忆失败（${filePath}）：校验不通过：${original.errors.join('；')}；` +
          '本次未写入，原文件保持不变。请按 docs/08-数据结构.md 修正后再试'
      );
    }
  }
  let json;
  try {
    json = JSON.stringify(memory, null, 2);
  } catch (err) {
    throw new Error(`保存记忆失败（${filePath}）：无法序列化为 JSON：${err?.message ?? err}；本次未写入`);
  }
  if (typeof json !== 'string') {
    throw new Error(
      `保存记忆失败（${filePath}）：无法序列化为 JSON（undefined、函数、Symbol 等顶层值）；本次未写入`
    );
  }
  const serialized = json + '\n';
  // 序列化有效性不依赖 validate：即使 validate:false 也要确认写出去的是合法 JSON。
  let roundTripped;
  try {
    roundTripped = JSON.parse(serialized);
  } catch {
    throw new Error(`保存记忆失败（${filePath}）：序列化结果不是合法 JSON；本次未写入`);
  }
  if (validate) {
    const result = validateMemory(roundTripped);
    if (!result.ok) {
      throw new Error(
        `保存记忆失败（${filePath}）：序列化后校验不通过：${result.errors.join('；')}；本次未写入，原文件保持不变`
      );
    }
  }
  const full = path.resolve(filePath);
  assertWritableTarget(full, filePath);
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
