// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/authority/rollback.mjs
// 一键回滚：按审计日志条目把 memory 反向恢复到 before 快照。
// - 支持 command: create / append / link；其它 command 抛 RollbackError；
// - 若日志的 after 快照与当前 memory 不一致（之后又有写入），拒绝回滚并抛 ROLLBACK_CONFLICT；
// - 只恢复快照里出现的书 / 胶囊 / 链接，其它书原样保留；
// - 不直接删文件、不写盘：返回恢复并校验过的新 memory 对象（不修改传入对象）；
// - 快照形状（写在日志的 before / after 里）：
//     { books: { [bookId]: book | null }, capsules: { [capsuleId]: capsule | null },
//       links: [{ fromBookId, toBookId, link: link | null }] }
//   null 表示「该对象不存在」。create → 删书 / 删胶囊；append → 删新胶囊并恢复旧顶；
//   link → 恢复 / 删除链接。

import { isDeepStrictEqual } from 'node:util';
import { validateMemory } from '../core/memory.mjs';

export const ROLLBACK_COMMANDS = Object.freeze(['create', 'append', 'link']);

export class RollbackError extends Error {
  constructor(message, { code = 'ROLLBACK' } = {}) {
    super(message);
    this.name = 'RollbackError';
    this.code = code;
  }
}

const isPlainObject = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

function cloneJson(value) {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

function normalizeSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) return null;
  const books = snapshot.books === undefined ? {} : snapshot.books;
  const capsules = snapshot.capsules === undefined ? {} : snapshot.capsules;
  const links = snapshot.links === undefined ? [] : snapshot.links;
  if (!isPlainObject(books) || !isPlainObject(capsules) || !Array.isArray(links)) return null;
  for (const value of Object.values(books)) {
    if (value !== null && !isPlainObject(value)) return null;
  }
  for (const value of Object.values(capsules)) {
    if (value !== null && !isPlainObject(value)) return null;
  }
  for (const entry of links) {
    if (
      !isPlainObject(entry) ||
      !isNonEmptyString(entry.fromBookId) ||
      !isNonEmptyString(entry.toBookId) ||
      !(entry.link === null || isPlainObject(entry.link))
    ) {
      return null;
    }
  }
  return { books, capsules, links };
}

// 在日志条目里找一条：按 logId，或 last=true 取最近一条带 before/after 的记录。
export function findWriteLogRecord(entries, { logId = null, last = false } = {}) {
  if (!Array.isArray(entries)) throw new RollbackError('entries 必须是日志条目数组', { code: 'ROLLBACK_USAGE' });
  if (logId !== null && last === true) {
    throw new RollbackError('logId 与 last 只能给一个', { code: 'ROLLBACK_USAGE' });
  }
  if (logId !== null) {
    if (!isNonEmptyString(logId)) throw new RollbackError('logId 必须是非空字符串', { code: 'ROLLBACK_USAGE' });
    const found = entries.find((r) => isPlainObject(r) && r.logId === logId);
    if (!found) throw new RollbackError(`找不到写入日志：${logId}`, { code: 'LOG_NOT_FOUND' });
    return found;
  }
  if (last !== true) {
    throw new RollbackError('需要 logId 或 last=true 二选一', { code: 'ROLLBACK_USAGE' });
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const r = entries[i];
    if (isPlainObject(r) && isNonEmptyString(r.logId) && r.before !== undefined && r.after !== undefined) {
      return r;
    }
  }
  throw new RollbackError('没有可回滚的写入日志', { code: 'LOG_MISSING' });
}

// 应用一条日志的 before 快照：返回新的 memory 对象（原对象不变），写后校验不通过会抛错。
export function rollbackMemory(memory, record, { validate = true } = {}) {
  if (!isPlainObject(memory)) throw new RollbackError('memory 必须是对象', { code: 'ROLLBACK_USAGE' });
  if (!isPlainObject(record)) throw new RollbackError('record 必须是日志对象', { code: 'LOG_INVALID' });
  if (!ROLLBACK_COMMANDS.includes(record.command)) {
    throw new RollbackError(
      `不支持回滚的 command：${String(record.command)}（只支持 ${ROLLBACK_COMMANDS.join(' / ')}）`,
      { code: 'UNSUPPORTED_COMMAND' }
    );
  }
  const before = normalizeSnapshot(record.before);
  if (!before) {
    throw new RollbackError(`写入日志 ${String(record.logId)} 的 before 快照形状不对，无法回滚`, { code: 'LOG_INVALID' });
  }
  const after = normalizeSnapshot(record.after);
  if (!after) {
    throw new RollbackError(`写入日志 ${String(record.logId)} 的 after 快照形状不对，无法确认当前状态`, { code: 'LOG_INVALID' });
  }
  const hasAfterEntries =
    Object.keys(after.books).length > 0 || Object.keys(after.capsules).length > 0 || after.links.length > 0;
  if (!hasAfterEntries) {
    throw new RollbackError(
      `写入日志 ${String(record.logId)} 的 after 快照为空，无法确认当前状态，拒绝回滚`,
      { code: 'LOG_INVALID' }
    );
  }
  // 每个会被 before 改到的对象，都必须在 after 里有对应的当前状态，便于做冲突检查。
  for (const id of Object.keys(before.books)) {
    if (!Object.prototype.hasOwnProperty.call(after.books, id)) {
      throw new RollbackError(
        `写入日志 ${String(record.logId)} 的 after 快照缺少书 ${id}，无法确认当前状态`,
        { code: 'LOG_INVALID' }
      );
    }
  }
  for (const id of Object.keys(before.capsules)) {
    if (!Object.prototype.hasOwnProperty.call(after.capsules, id)) {
      throw new RollbackError(
        `写入日志 ${String(record.logId)} 的 after 快照缺少胶囊 ${id}，无法确认当前状态`,
        { code: 'LOG_INVALID' }
      );
    }
  }
  for (const entry of before.links) {
    const has = after.links.some(
      (e) => e.fromBookId === entry.fromBookId && e.toBookId === entry.toBookId
    );
    if (!has) {
      throw new RollbackError(
        `写入日志 ${String(record.logId)} 的 after 快照缺少链接 ${entry.fromBookId}→${entry.toBookId}，无法确认当前状态`,
        { code: 'LOG_INVALID' }
      );
    }
  }
  // 冲突检查：日志之后若还有针对同一对象的更新，直接用旧 before 覆盖会静默丢掉新写入。
  const conflict = (what) => new RollbackError(
    `回滚冲突：日志 ${String(record.logId)} 之后 ${what} 还有更新；请先倒序回滚更新的日志，或只回滚最新一条`,
    { code: 'ROLLBACK_CONFLICT' }
  );
  for (const [id, expected] of Object.entries(after.books)) {
    const current = memory.books.find((b) => isPlainObject(b) && b.id === id) ?? null;
    if (!isDeepStrictEqual(current, expected)) throw conflict(`书 ${id}`);
  }
  for (const [id, expected] of Object.entries(after.capsules)) {
    const current = memory.capsules.find((c) => isPlainObject(c) && c.id === id) ?? null;
    if (!isDeepStrictEqual(current, expected)) throw conflict(`胶囊 ${id}`);
  }
  for (const entry of after.links) {
    const book = memory.books.find((b) => isPlainObject(b) && b.id === entry.fromBookId) ?? null;
    const currentLink = book && Array.isArray(book.links)
      ? book.links.find((l) => isPlainObject(l) && l.toBookId === entry.toBookId) ?? null
      : null;
    if (!isDeepStrictEqual(currentLink, entry.link)) throw conflict(`链接 ${entry.fromBookId}→${entry.toBookId}`);
  }

  const next = structuredClone(memory);
  if (!Array.isArray(next.books) || !Array.isArray(next.capsules)) {
    throw new RollbackError('memory.books / memory.capsules 必须是数组', { code: 'ROLLBACK_USAGE' });
  }

  // 1) 书：null → 删书；对象 → 替换或补回。
  for (const [id, value] of Object.entries(before.books)) {
    const idx = next.books.findIndex((b) => isPlainObject(b) && b.id === id);
    if (value === null) {
      if (idx !== -1) next.books.splice(idx, 1);
    } else if (idx !== -1) {
      next.books[idx] = cloneJson(value);
    } else {
      next.books.push(cloneJson(value));
    }
  }

  // 2) 胶囊：null → 删胶囊；对象 → 替换或补回。
  for (const [id, value] of Object.entries(before.capsules)) {
    const idx = next.capsules.findIndex((c) => isPlainObject(c) && c.id === id);
    if (value === null) {
      if (idx !== -1) next.capsules.splice(idx, 1);
    } else if (idx !== -1) {
      next.capsules[idx] = cloneJson(value);
    } else {
      next.capsules.push(cloneJson(value));
    }
  }

  // 3) 链接：按 before 恢复 / 删除；源书必须存在（快照不自洽就报错，不静默跳过）。
  for (const entry of before.links) {
    const book = next.books.find((b) => isPlainObject(b) && b.id === entry.fromBookId);
    if (!book) {
      throw new RollbackError(
        `before 快照的链接 ${entry.fromBookId}→${entry.toBookId} 找不到源书，无法回滚`,
        { code: 'LOG_INVALID' }
      );
    }
    if (!Array.isArray(book.links)) book.links = [];
    const idx = book.links.findIndex((l) => isPlainObject(l) && l.toBookId === entry.toBookId);
    if (entry.link === null) {
      if (idx !== -1) book.links.splice(idx, 1);
    } else if (idx !== -1) {
      book.links[idx] = cloneJson(entry.link);
    } else {
      book.links.push(cloneJson(entry.link));
    }
  }

  if (validate) {
    const result = validateMemory(next);
    if (!result.ok) {
      throw new RollbackError(`回滚后校验失败：${result.errors.join('；')}`, { code: 'ROLLBACK_VALIDATION' });
    }
  }
  return next;
}
