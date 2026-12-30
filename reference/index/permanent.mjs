// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/index/permanent.mjs
// 永久记忆（docs/03-记忆.md §5.4）的确定性参考实现。
//
// 口径：
// - 由主人确定；独立记录 kind = 'secret'，不挂书栈（没有 bookId，不进 book.stack / top）；
// - 全部放最热层（layer = 'hottest'），永不自动降层、永不自动删；
// - 每条 useCount 从 0 起；被提起（touch）时 +1 并重置 lastTouchedAt；
// - 有固定区上限 cap（默认 21）；超限拒写，
//   不压缩、不淘汰已有记录；
// - 删除只能由主人显式调用 remove；
// - 排序：useCount 多的在前（被先用）→ lastTouchedAt 新的在前 → id 升序；
//   次数少的仍留在最热层保护位，不会因为次数少被降层或删除；
// - 提醒：永久记忆只放长期记忆，不要用它存密码、API key 这类密钥。
//
// 时间口径：at / now 由调用方传入，本模块不读系统时钟；
// 接受 ISO 8601 字符串、Date 或毫秒时间戳（number）。
// 数字一律按「毫秒」解释（不按秒）；推荐传 ISO 字符串或毫秒数。
//
// 约定：add / touch / remove 返回新 store，不修改传入的 store 或其中的记录。

export const PERMANENT_KIND = 'secret';
export const PERMANENT_LAYER = 'hottest';
export const DEFAULT_CAP = 21;
export const PERMANENT_KEY_WARNING =
  '永久记忆只放长期记忆；不要存密码、API key 这类密钥，密钥请放专门的密钥管理。';

function toMs(value, label) {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return ms;
  } else if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  throw new Error(`permanent: ${label} 不是可解析的时间（可用 ISO 字符串、Date 或毫秒数）：${JSON.stringify(value)}`);
}

function toISO(value, label) {
  return new Date(toMs(value, label)).toISOString();
}

function normalizeCap(value) {
  if (value === undefined || value === null) return DEFAULT_CAP;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`permanent: cap 必须是 >= 0 的整数：${JSON.stringify(value)}`);
  }
  return value;
}

function assertStore(store) {
  if (
    !store ||
    typeof store !== 'object' ||
    !Array.isArray(store.items) ||
    !Number.isInteger(store.cap) ||
    store.cap < 0
  ) {
    throw new Error('permanent: store 无效（请用 createPermanentMemory 创建）');
  }
}

/**
 * 新建一个内存 store。
 * @param {{cap?: number}} [opts]
 * @returns {{cap: number, items: object[]}}
 */
export function createPermanentMemory({ cap = DEFAULT_CAP } = {}) {
  return { cap: normalizeCap(cap), items: [] };
}

/**
 * 显式写入一条永久记忆。返回新 store；不改入参。
 * 超限、重复 id、字段非法都抛错（不压缩、不淘汰、不覆盖）。
 * @param {{cap: number, items: object[]}} store
 * @param {{id: string, what: string, title?: string, feel?: string, at: any}} input
 */
export function add(store, input) {
  assertStore(store);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('permanent: add 需要一条记录对象');
  }
  const id = input.id;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('permanent: id 必须是非空字符串');
  }
  if (store.items.some((item) => item.id === id)) {
    throw new Error(`permanent: id 已存在（不会覆盖）：${id}`);
  }
  if (store.items.length >= store.cap) {
    throw new Error(`permanent: 固定区已满（cap=${store.cap}），拒写，不压缩、不淘汰`);
  }
  const what = input.what;
  if (typeof what !== 'string' || what.trim() === '') {
    throw new Error(`permanent: ${id} 的 what 必须是非空字符串`);
  }
  const title = input.title === undefined || input.title === null ? '' : input.title;
  if (typeof title !== 'string') throw new Error(`permanent: ${id} 的 title 必须是字符串`);
  const feel = input.feel === undefined || input.feel === null ? '' : input.feel;
  if (typeof feel !== 'string') throw new Error(`permanent: ${id} 的 feel 必须是字符串`);
  const at = toISO(input.at, `${id}.at`);

  const record = {
    id,
    kind: PERMANENT_KIND,
    title,
    what,
    feel,
    at,
    lastTouchedAt: at,
    useCount: 0,
    layer: PERMANENT_LAYER,
  };
  return { cap: store.cap, items: [...store.items, record] };
}

/**
 * 被提起：useCount + 1，lastTouchedAt 重置为 now；仍在最热层。返回新 store。
 * @param {{cap: number, items: object[]}} store
 * @param {string} id
 * @param {any} now 调用方给出的时刻
 */
export function touch(store, id, now) {
  assertStore(store);
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('permanent: touch 需要 id');
  }
  const nowISO = toISO(now, 'now');
  const index = store.items.findIndex((item) => item.id === id);
  if (index === -1) throw new Error(`permanent: 不存在：${id}`);
  const current = store.items[index];
  const updated = {
    ...current,
    useCount: current.useCount + 1,
    lastTouchedAt: nowISO,
    layer: PERMANENT_LAYER,
  };
  const items = store.items.slice();
  items[index] = updated;
  return { cap: store.cap, items };
}

/**
 * 显式删除（只能由主人要求调用）。返回新 store；不存在则抛错。
 * @param {{cap: number, items: object[]}} store
 * @param {string} id
 */
export function remove(store, id) {
  assertStore(store);
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('permanent: remove 需要 id');
  }
  if (!store.items.some((item) => item.id === id)) {
    throw new Error(`permanent: 不存在：${id}`);
  }
  return { cap: store.cap, items: store.items.filter((item) => item.id !== id) };
}

/**
 * 列出全部永久记忆（返回副本，按以下规则排序）：
 * useCount 降序（次数多的在前，被先用）→ lastTouchedAt 降序（新的在前）→ id 升序。
 * 所有条目都在最热层（layer = 'hottest'），不随时间衰减、不会被自动删除。
 * @param {{cap: number, items: object[]}} store
 * @returns {object[]}
 */
export function list(store) {
  assertStore(store);
  return store.items
    .map((item) => ({ ...item }))
    .sort((a, b) => {
      if (b.useCount !== a.useCount) return b.useCount - a.useCount;
      const ta = toMsOrZero(a.lastTouchedAt);
      const tb = toMsOrZero(b.lastTouchedAt);
      if (tb !== ta) return tb - ta;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

function toMsOrZero(value) {
  try {
    return toMs(value, 'lastTouchedAt');
  } catch {
    return 0;
  }
}
