// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/core/memory.mjs
// 确定性记忆核心（最小参考实现）：
// 书 = 一条线索；胶囊 = 每一版；书是一个栈，栈顶 = 当前有效版本。
// 只处理「入栈胶囊」的最小闭环；不做自动抽取、自动建链、多 Agent 自动共享。
// 写操作返回新的 memory 对象（不修改传入对象）；写后 validate 不通过会抛错。

export const SCHEMA_VERSION = 1;
export const CAPSULE_STATUS = ['active', 'superseded', 'invalidated', 'stale'];
export const NODE_STATES = ['未完成', '已完成', '待定'];
export const NODE_STATE_PENDING = '待定';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlainObject = (v) =>
  isObject(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

// 书放在「区/架」里（shelf 字符串，例：手/craft、心/us/pact）。
// 区（第一段）决定 proximity：心 → 1，手 → 2，房间 → 3，屋外 → 4；新加区默认 3。
export function proximityForShelf(shelf) {
  const zone = String(shelf ?? '').trim().split('/')[0];
  switch (zone) {
    case '心': return 1;
    case '手': return 2;
    case '房间': return 3;
    case '屋外': return 4;
    default: return 3;
  }
}

// id 只当标识符用；如果不小心被当作文件名拼进路径，不能让它穿越目录。
// 允许中文和连字符等普通字符；拒绝路径分隔符、控制字符和 "." / ".."。
function idIssue(value, label) {
  if (!isNonEmptyString(value)) return `${label} 必须是非空字符串`;
  if (value === '.' || value === '..') return `${label} 不能是 "." 或 ".."（会被当成路径穿越）`;
  if (/[\\/\u0000-\u001f]/.test(value)) {
    return `${label} 不能包含路径分隔符或控制字符（${JSON.stringify(value)}）`;
  }
  return null;
}

// 判断一个值能否无损地放进 JSON（拒绝函数 / undefined / NaN / Date / 普通对象以外的实例 / 环 /
// 稀疏数组 / Symbol 键 / 不可枚举属性）
function isJsonValue(value, stack = new Set()) {
  if (value === null) return true;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return true;
  if (type === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (type !== 'object') return false;
  if (stack.has(value)) return false;
  stack.add(value);
  let ok;
  if (Array.isArray(value)) {
    ok = Object.getPrototypeOf(value) === Array.prototype && Object.getOwnPropertySymbols(value).length === 0;
    if (ok) {
      const keys = Object.getOwnPropertyNames(value).filter((name) => name !== 'length');
      ok =
        keys.length === value.length &&
        keys.every((key) => {
          const index = Number(key);
          const desc = Object.getOwnPropertyDescriptor(value, key);
          return desc !== undefined && Number.isInteger(index) && index >= 0 && index < value.length &&
            String(index) === key && desc.enumerable && 'value' in desc && isJsonValue(desc.value, stack);
        });
    }
  } else if (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) {
    const names = Object.getOwnPropertyNames(value);
    ok =
      Object.getOwnPropertySymbols(value).length === 0 &&
      names.length === Object.keys(value).length &&
      names.every((name) => {
        const desc = Object.getOwnPropertyDescriptor(value, name);
        return desc !== undefined && desc.enumerable && 'value' in desc && isJsonValue(desc.value, stack);
      });
  } else {
    ok = false;
  }
  stack.delete(value);
  return ok;
}

export function emptyMemory() {
  return { schemaVersion: SCHEMA_VERSION, books: [], capsules: [] };
}

// 校验本文件/本仓库模板约定：书 / 胶囊 / 栈 / 链接的不变量。
// 返回 { ok, errors }，不抛错；写完后用于决定是否落盘。
export function validateMemory(memory) {
  const errors = [];
  if (!isObject(memory)) return { ok: false, errors: ['顶层必须是对象'] };
  if (!Number.isInteger(memory.schemaVersion) || memory.schemaVersion < 1) {
    errors.push(`schemaVersion 必须是正整数（当前模板为 ${SCHEMA_VERSION}）`);
  } else if (memory.schemaVersion > SCHEMA_VERSION) {
    errors.push(
      `schemaVersion=${memory.schemaVersion} 高于本实现支持的最高版本 ${SCHEMA_VERSION}；` +
        '请先按 docs/08-数据结构.md §8 手动迁移，或换用支持该版本的代码，不要用旧代码写回'
    );
  } else if (memory.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion=${memory.schemaVersion} 不是当前支持的版本 ${SCHEMA_VERSION}；请按 docs/08-数据结构.md §8 手动迁移`);
  }
  if (!Array.isArray(memory.books)) errors.push('books 必须是数组');
  if (!Array.isArray(memory.capsules)) errors.push('capsules 必须是数组');
  if (errors.length) return { ok: false, errors };

  // ---- 书 ----
  const bookIds = new Set();
  for (const [i, book] of memory.books.entries()) {
    const where = `books[${i}]`;
    if (!isObject(book)) { errors.push(`${where} 必须是对象`); continue; }
    const bookIdIssue = idIssue(book.id, `${where}.id`);
    if (bookIdIssue) errors.push(bookIdIssue);
    else if (bookIds.has(book.id)) errors.push(`${where}.id 重复：${book.id}`);
    else bookIds.add(book.id);
    if (!isNonEmptyString(book.title)) errors.push(`${where}.title 必须是非空字符串`);
    if (!isNonEmptyString(book.shelf)) {
      errors.push(`${where}.shelf 必须是非空字符串`);
    } else {
      const parts = book.shelf.trim().split('/');
      if (parts.length < 2 || parts.some((part) => part.trim() === '')) {
        errors.push(`${where}.shelf 必须是「区/架」形式，每段非空（例：手/craft、心/us/pact）`);
      }
    }
    if (!Array.isArray(book.stack) || book.stack.some((x) => !isNonEmptyString(x))) {
      errors.push(`${where}.stack 必须是非空字符串组成的数组`);
    } else {
      if (book.stack.length === 0) errors.push(`${where}.stack 不能为空（top 需要指向栈顶胶囊）`);
      if (!isNonEmptyString(book.top)) errors.push(`${where}.top 必须是非空字符串`);
      else if (book.stack[0] !== book.top) errors.push(`${where}.top 必须等于 stack[0]（示例约定栈顶在前）`);
      const seen = new Set();
      for (const cid of book.stack) {
        if (seen.has(cid)) errors.push(`${where}.stack 有重复胶囊 id：${cid}`);
        seen.add(cid);
      }
    }
    if (book.proximity !== undefined && !(Number.isInteger(book.proximity) && book.proximity >= 1 && book.proximity <= 4)) {
      errors.push(`${where}.proximity 必须是 1..4 的整数`);
    }
    if (book.links !== undefined) {
      if (!Array.isArray(book.links)) { errors.push(`${where}.links 必须是数组`); continue; }
      const seenTo = new Set();
      for (const [j, link] of book.links.entries()) {
        const lw = `${where}.links[${j}]`;
        if (!isObject(link) || !isNonEmptyString(link.toBookId)) { errors.push(`${lw}.toBookId 必须是非空字符串`); continue; }
        if (seenTo.has(link.toBookId)) errors.push(`${lw} 重复指向 ${link.toBookId}（同一对书唯一）`);
        seenTo.add(link.toBookId);
        if (link.kind !== undefined && !isNonEmptyString(link.kind)) errors.push(`${lw}.kind 必须是非空字符串`);
        if (link.weight !== undefined && !(typeof link.weight === 'number' && Number.isFinite(link.weight) && link.weight > 0)) {
          errors.push(`${lw}.weight 必须是正数`);
        }
      }
    }
  }

  // ---- 胶囊 ----
  const capIds = new Set();
  for (const [i, cap] of memory.capsules.entries()) {
    const where = `capsules[${i}]`;
    if (!isObject(cap)) { errors.push(`${where} 必须是对象`); continue; }
    const capIdIssue = idIssue(cap.id, `${where}.id`);
    if (capIdIssue) errors.push(capIdIssue);
    else if (capIds.has(cap.id)) errors.push(`${where}.id 重复：${cap.id}`);
    else capIds.add(cap.id);
    for (const field of ['at', 'what']) {
      if (!isNonEmptyString(cap[field])) errors.push(`${where}.${field} 必须是非空字符串`);
    }
    if (cap.feel !== undefined && typeof cap.feel !== 'string') errors.push(`${where}.feel 必须是字符串`);
    if (!CAPSULE_STATUS.includes(cap.status)) errors.push(`${where}.status 必须是 ${CAPSULE_STATUS.join(' / ')}`);
    if (!NODE_STATES.includes(cap.nodeState)) errors.push(`${where}.nodeState 必须是 ${NODE_STATES.join(' / ')}`);
    if (cap.nodeState === NODE_STATE_PENDING) errors.push(`${where}.nodeState=待定 不进栈；请放独立待定区`);
    if (!isNonEmptyString(cap.bookId)) errors.push(`${where}.bookId 必须是非空字符串`);
    if (!isNonEmptyString(cap.ref) && !(isPlainObject(cap.ref) && isJsonValue(cap.ref))) {
      errors.push(`${where}.ref 必须是非空字符串或 JSON 对象（不能含函数 / undefined / NaN / Date / 环）`);
    }
    if (cap.tags !== undefined && (!Array.isArray(cap.tags) || cap.tags.some((t) => typeof t !== 'string'))) {
      errors.push(`${where}.tags 必须是字符串数组`);
    }
    if (cap.importance !== undefined && !(typeof cap.importance === 'number' && Number.isFinite(cap.importance))) {
      errors.push(`${where}.importance 必须是数字`);
    }
  }

  // ---- 书与胶囊的引用关系 ----
  const capById = new Map();
  for (const cap of memory.capsules) {
    if (isObject(cap) && isNonEmptyString(cap.id) && !capById.has(cap.id)) capById.set(cap.id, cap);
  }
  const placedIn = new Map(); // capId -> bookId
  for (const [i, book] of memory.books.entries()) {
    if (!isObject(book) || !Array.isArray(book.stack) || !isNonEmptyString(book.id)) continue;
    for (const cid of book.stack) {
      const cap = capById.get(cid);
      if (!cap) { errors.push(`books[${i}].stack 引用了不存在的胶囊：${cid}`); continue; }
      if (placedIn.has(cid)) errors.push(`胶囊 ${cid} 同时出现在多本书里`);
      placedIn.set(cid, book.id);
      if (cap.bookId !== book.id) errors.push(`胶囊 ${cid} 的 bookId=${cap.bookId} 与所在书 ${book.id} 不一致`);
      if (cid !== book.top && cap.status === 'active') errors.push(`书 ${book.id} 有多个 active 胶囊：${cid} 不是栈顶却 active`);
    }
    if (isNonEmptyString(book.top)) {
      const topCap = capById.get(book.top);
      if (!topCap) errors.push(`books[${i}].top 指向不存在的胶囊：${book.top}`);
      else if (topCap.status !== 'active') errors.push(`books[${i}].top 胶囊 ${book.top} 不是 active`);
    }
  }
  for (const cap of memory.capsules) {
    if (isObject(cap) && isNonEmptyString(cap.id) && !placedIn.has(cap.id)) {
      errors.push(`胶囊 ${cap.id} 没有出现在任何书的 stack 里（本模块只管入栈胶囊）`);
    }
  }

  // ---- 链接目标引用 ----
  for (const [i, book] of memory.books.entries()) {
    if (!isObject(book) || !Array.isArray(book.links)) continue;
    for (const [j, link] of book.links.entries()) {
      if (isObject(link) && isNonEmptyString(link.toBookId) && !bookIds.has(link.toBookId)) {
        errors.push(`books[${i}].links[${j}] 指向不存在的书：${link.toBookId}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

// 取某本书的栈顶胶囊（不存在返回 null）
export function getTopCapsule(memory, bookId) {
  const book = memory?.books?.find((b) => b.id === bookId);
  if (!book) return null;
  return memory?.capsules?.find((c) => c.id === book.top) ?? null;
}

// 把一颗新胶囊压进书栈顶：
// - 书不存在则新建（需要 book.title / book.shelf）；
// - 旧顶若存在：nodeState=已完成、status=superseded（模板写入流程约定）；
// - 新胶囊 status=active、默认 nodeState=未完成，放到 stack[0]；
// - 写后 validate 不通过会抛错（调用方拿不到半截状态）。
export function appendCapsule(memory, { book, capsule } = {}) {
  if (!isObject(memory)) throw new Error('memory 必须是对象');
  if (!isObject(book) || !isNonEmptyString(book.id)) throw new Error('appendCapsule 需要 book.id');
  if (!isObject(capsule) || !isNonEmptyString(capsule.id)) throw new Error('appendCapsule 需要 capsule.id');
  if (isPlainObject(capsule.ref) && !isJsonValue(capsule.ref)) {
    throw new Error('capsule.ref 必须是无损 JSON 对象（不能含空位数组 / Symbol 键 / 不可枚举属性）');
  }

  const next = structuredClone(memory);
  if (!Array.isArray(next.books) || !Array.isArray(next.capsules)) throw new Error('memory.books / memory.capsules 必须是数组');
  if (next.capsules.some((c) => c.id === capsule.id)) throw new Error(`胶囊 id 重复：${capsule.id}`);

  let target = next.books.find((b) => b.id === book.id);
  if (!target) {
    if (!isNonEmptyString(book.title)) throw new Error('新书需要 book.title');
    if (!isNonEmptyString(book.shelf)) throw new Error('新书需要 book.shelf');
    target = {
      id: book.id,
      title: book.title,
      shelf: book.shelf,
      stack: [],
      top: null,
      proximity: book.proximity ?? proximityForShelf(book.shelf),
      status: 'active',
      links: Array.isArray(book.links) ? structuredClone(book.links) : [],
    };
    next.books.push(target);
  }

  const oldTop = target.top ? next.capsules.find((c) => c.id === target.top) : null;
  if (oldTop) {
    oldTop.status = 'superseded';
    oldTop.nodeState = '已完成';
  }

  const nodeState = capsule.nodeState ?? '未完成';
  if (nodeState === NODE_STATE_PENDING) {
    throw new Error('待定胶囊不进栈：请先放独立待定区，审批通过后再 appendCapsule');
  }
  if (nodeState !== '未完成') {
    throw new Error(`新入栈胶囊的 nodeState 只能是「未完成」（模板约定；收到：${nodeState}）`);
  }

  const fresh = {
    id: capsule.id,
    at: capsule.at,
    what: capsule.what,
    feel: capsule.feel ?? '',
    status: 'active',
    nodeState: '未完成',
    ref: isPlainObject(capsule.ref) ? structuredClone(capsule.ref) : capsule.ref,
    bookId: target.id,
    tags: Array.isArray(capsule.tags) ? [...capsule.tags] : [],
    importance: capsule.importance ?? 1,
  };
  next.capsules.push(fresh);
  target.stack.unshift(fresh.id);
  target.top = fresh.id;

  const result = validateMemory(next);
  if (!result.ok) throw new Error(`写入后校验失败：${result.errors.join('；')}`);
  return next;
}

// 加显式书间链接（同一对 (fromBook, toBook) 重复写 = 更新）
export function linkBooks(memory, fromBookId, link = {}) {
  if (!isObject(memory)) throw new Error('memory 必须是对象');
  if (!isNonEmptyString(fromBookId)) throw new Error('linkBooks 需要 fromBookId');
  if (!isObject(link) || !isNonEmptyString(link.toBookId)) throw new Error('link 需要 toBookId');
  const next = structuredClone(memory);
  const from = next.books.find((b) => b.id === fromBookId);
  if (!from) throw new Error(`找不到书：${fromBookId}`);
  if (!next.books.some((b) => b.id === link.toBookId)) throw new Error(`找不到目标书：${link.toBookId}`);
  if (!Array.isArray(from.links)) from.links = [];
  const previous = from.links.find((l) => l.toBookId === link.toBookId);
  const fresh = {
    toBookId: link.toBookId,
    kind: isNonEmptyString(link.kind) ? link.kind : 'related',
    weight: typeof link.weight === 'number' ? link.weight : 1,
    why: typeof link.why === 'string' ? link.why : previous?.why ?? '',
  };
  // 时间戳不由核心生成（保持确定性）：调用者显式给才写；更新时没给就沿用旧值。
  const createdAt = isNonEmptyString(link.createdAt) ? link.createdAt : previous?.createdAt;
  if (isNonEmptyString(createdAt)) fresh.createdAt = createdAt;
  const idx = from.links.findIndex((l) => l.toBookId === fresh.toBookId);
  if (idx >= 0) from.links[idx] = fresh;
  else from.links.push(fresh);

  const result = validateMemory(next);
  if (!result.ok) throw new Error(`链接后校验失败：${result.errors.join('；')}`);
  return next;
}
