// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/authority/candidate.mjs
// 候选胶囊队列：其他窗口只投候选（独立 JSONL），不写正式书 / 胶囊 / 索引；
// 主窗读候选、自己写正式胶囊，再 accept / merge / reject。
// 字段：{v, id, at, sessionId, what, feel, ref, why}
// - 必填：id（缺省自动生成）/ at（缺省 now）/ sessionId / what / feel；
// - ref 可为字符串或普通对象（缺省 null）；why 可为字符串（缺省 null）。
// 一行用法（本模块只导出函数，不内置 CLI）：
//   node --input-type=module -e "import { appendCandidate } from './reference/authority/candidate.mjs';
//   appendCandidate('candidate.jsonl', { sessionId: 'win-2', what: '发生了什么', feel: '当时的感受' })"
// 文件只追加不改写；读时坏行计入 badCount / badLines，不静默丢弃。

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const CANDIDATE_VERSION = 1;

const isPlainObject = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

function toIso(value, label) {
  if (value === undefined || value === null) {
    throw new Error(`candidate: ${label} 不是有效时间（${String(value)}）`);
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`candidate: ${label} 不是有效时间：${String(value)}`);
  }
  return d.toISOString();
}

export function newCandidateId() {
  return `cand-${randomBytes(6).toString('hex')}`;
}

// 校验一条候选记录，返回 { ok, errors }，不抛错。
export function validateCandidate(row) {
  const errors = [];
  if (!isPlainObject(row)) return { ok: false, errors: ['候选必须是 JSON 对象'] };
  if (row.v !== undefined && row.v !== CANDIDATE_VERSION) {
    errors.push(`v 必须是 ${CANDIDATE_VERSION}`);
  }
  for (const key of ['id', 'at', 'sessionId', 'what', 'feel']) {
    if (!isNonEmptyString(row[key])) errors.push(`${key} 必填（非空字符串）`);
  }
  if (isNonEmptyString(row.at) && Number.isNaN(Date.parse(row.at))) {
    errors.push('at 必须是可解析的时间');
  }
  if (row.ref !== undefined && row.ref !== null && typeof row.ref !== 'string' && !isPlainObject(row.ref)) {
    errors.push('ref 只能是字符串、对象或 null');
  }
  if (row.why !== undefined && row.why !== null && typeof row.why !== 'string') {
    errors.push('why 只能是字符串或 null');
  }
  return { ok: errors.length === 0, errors };
}

// 追加一条候选到 JSONL（一行一条）。不碰正式记忆。
export function appendCandidate(filePath, input, { now = new Date() } = {}) {
  if (!isNonEmptyString(filePath)) throw new Error('candidate: filePath 必填（非空字符串）');
  if (!isPlainObject(input)) throw new Error('candidate: 投递内容必须是对象');
  for (const key of ['sessionId', 'what', 'feel']) {
    if (!isNonEmptyString(input[key])) throw new Error(`candidate: ${key} 必填（非空字符串）`);
  }
  if (input.ref !== undefined && input.ref !== null && typeof input.ref !== 'string' && !isPlainObject(input.ref)) {
    throw new Error('candidate: ref 只能是字符串、对象或 null');
  }
  if (input.why !== undefined && input.why !== null && typeof input.why !== 'string') {
    throw new Error('candidate: why 只能是字符串或 null');
  }
  const id = input.id === undefined ? newCandidateId() : input.id;
  if (!isNonEmptyString(id)) throw new Error('candidate: id 必须是非空字符串');
  const record = {
    v: CANDIDATE_VERSION,
    id,
    at: toIso(input.at === undefined ? now : input.at, 'at'),
    sessionId: input.sessionId,
    what: input.what,
    feel: input.feel,
    ref: input.ref === undefined ? null : input.ref,
    why: input.why === undefined ? null : input.why,
  };
  const check = validateCandidate(record);
  if (!check.ok) throw new Error(`candidate: 校验失败：${check.errors.join('；')}`);

  const target = path.resolve(filePath);
  const existing = readCandidates(target);
  if (existing.entries.some((e) => e.id === record.id)) {
    throw new Error(`candidate: id 重复：${record.id}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.appendFileSync(target, `${JSON.stringify(record)}\n`, 'utf8');
  return record;
}

// 读候选 JSONL（只读）。坏行不静默：计入 badCount / badLines（最多记 20 行）。
export function readCandidates(filePath) {
  if (!isNonEmptyString(filePath)) throw new Error('candidate: filePath 必填（非空字符串）');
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
      const check = validateCandidate(parsed);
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
    if (seen.has(entry.id)) dup.add(entry.id);
    seen.add(entry.id);
  }
  return { exists: true, file: target, entries, badLines, badCount, duplicateIds: [...dup] };
}
