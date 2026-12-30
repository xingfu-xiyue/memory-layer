// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/authority/write-log.mjs
// 写入审计日志（追加 JSONL）：每次成功的书写一行，字段按 docs/03-记忆.md §3：
//   {ts, logId, sessionId, tool, command, via: 'master'|'emergency', target, before, after}
// - logId 必须唯一（同文件重复就拒绝追加）；
// - before / after 只放受影响对象的快照（不是整库），形状由回滚模块解释；
// - 写日志失败直接抛错，不吞掉当成功。

import fs from 'node:fs';
import path from 'node:path';

export const WRITE_LOG_VIA = Object.freeze(['master', 'emergency']);

const isPlainObject = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

// 校验一条审计记录，返回 { ok, errors }，不抛错。
export function validateWriteLogRecord(record) {
  const errors = [];
  if (!isPlainObject(record)) return { ok: false, errors: ['日志记录必须是 JSON 对象'] };
  for (const key of ['ts', 'logId', 'sessionId', 'tool', 'command']) {
    if (!isNonEmptyString(record[key])) errors.push(`${key} 必填（非空字符串）`);
  }
  if (isNonEmptyString(record.ts) && Number.isNaN(Date.parse(record.ts))) {
    errors.push('ts 必须是可解析的时间');
  }
  if (!WRITE_LOG_VIA.includes(record.via)) {
    errors.push(`via 只能是 ${WRITE_LOG_VIA.join(' / ')}`);
  }
  for (const key of ['target', 'before', 'after']) {
    if (!isPlainObject(record[key])) errors.push(`${key} 必须是对象`);
  }
  return { ok: errors.length === 0, errors };
}

// 读全部日志行（只读）。坏行计入 badCount / badLines（最多记 20 行），重复 logId 计入 duplicateIds。
export function readWriteLog(filePath) {
  if (!isNonEmptyString(filePath)) throw new Error('write-log: filePath 必填（非空字符串）');
  const target = path.resolve(filePath);
  if (!fs.existsSync(target)) {
    return { exists: false, file: target, entries: [], badLines: [], badCount: 0, duplicateIds: [] };
  }
  const raw = fs.readFileSync(target, 'utf8');
  const entries = [];
  const badLines = [];
  let badCount = 0;
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    try {
      const parsed = JSON.parse(line);
      const check = validateWriteLogRecord(parsed);
      if (!check.ok) {
        badCount += 1;
        if (badLines.length < 20) badLines.push({ line: i + 1, error: check.errors.join('；') });
        continue;
      }
      entries.push(parsed);
    } catch (error) {
      badCount += 1;
      if (badLines.length < 20) badLines.push({ line: i + 1, error: String(error?.message ?? error) });
    }
  }
  const seen = new Set();
  const dup = new Set();
  for (const entry of entries) {
    if (seen.has(entry.logId)) dup.add(entry.logId);
    seen.add(entry.logId);
  }
  return { exists: true, file: target, entries, badLines, badCount, duplicateIds: [...dup] };
}

// 追加一行审计日志。先校验字段与 logId 唯一；任何一步失败都抛错（本次不写入）。
export function appendWriteLog(filePath, record) {
  if (!isNonEmptyString(filePath)) throw new Error('write-log: filePath 必填（非空字符串）');
  const check = validateWriteLogRecord(record);
  if (!check.ok) throw new Error(`write-log: 校验不通过：${check.errors.join('；')}`);
  const target = path.resolve(filePath);
  const existing = readWriteLog(target);
  if (existing.entries.some((e) => e.logId === record.logId)) {
    throw new Error(`write-log: logId 重复：${record.logId}`);
  }
  let line;
  try {
    line = JSON.stringify(record);
  } catch (error) {
    throw new Error(`write-log: 记录无法序列化：${String(error?.message ?? error)}`);
  }
  if (typeof line !== 'string') throw new Error('write-log: 记录无法序列化为 JSON');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.appendFileSync(target, `${line}\n`, 'utf8');
  return record;
}
