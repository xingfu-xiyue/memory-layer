// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/index/old-library.mjs
// 旧图书馆兜底（新旧同查）的确定性参考实现，对应 docs/03-记忆.md §5.2：
// - oldFallback 开启时新旧同查：新条在前、旧条在后；旧条块前附提示；
// - 去重保守：旧条精确等于新条，或旧条是较短一方且旧条是新条前缀 → 丢旧；其它相似 / 重复不丢；
// - 旧条上限默认 2；0 = 不附旧条并短路；
// - 旧馆加载失败 / 超时只记 failure，不影响新条；纯数据、不读文件、不联网（加载器由调用方注入）。

/** 旧条前的提示文本：明确新旧顺序与冲突口径（原文照 docs/03 §5.2）。 */
export const OLD_LIBRARY_NOTE = '来自旧图书馆，较早，可能与上文重复或已过时，冲突时以上文为准';
export const DEFAULT_MAX_OLD_ITEMS = 2;
export const DEFAULT_OLD_TIMEOUT_MS = 3000;

/**
 * 旧条上限归一化：非负整数按值；其它（含负数、小数、NaN）回退默认 2。
 * @param {number} value
 * @returns {number}
 */
export function normalizeMaxOldItems(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MAX_OLD_ITEMS;
}

function textOf(item) {
  if (typeof item === 'string') return item.trim();
  if (item && typeof item === 'object' && typeof item.text === 'string') return item.text.trim();
  return '';
}

function copyItem(item, source, note) {
  const base = typeof item === 'string' ? { text: item.trim() } : { ...item, text: textOf(item) };
  return { ...base, source, ...(note ? { note } : {}) };
}

function normalizeList(list, source, note) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => copyItem(item, source, note)).filter((item) => item.text);
}

// 保守去重：只丢「旧条精确等于新条」或「旧条较短且是新条前缀」；新条是旧条前缀（旧更长）不丢。
function isDroppedDuplicate(oldText, newTexts) {
  return newTexts.some(
    (newText) => oldText === newText || (oldText.length < newText.length && newText.startsWith(oldText))
  );
}

function joinMergedText(newList, oldList) {
  const newText = newList.map((item) => item.text).join('\n');
  if (oldList.length === 0) return newText;
  const oldBlock = `${OLD_LIBRARY_NOTE}\n${oldList.map((item) => item.text).join('\n')}`;
  return newText ? `${newText}\n\n${oldBlock}` : oldBlock;
}

/**
 * 合并新旧条目（纯函数，不改输入）：
 * - 新条原样保留、顺序不动；旧条先按保守规则去重、再截断到上限；
 * - 合并文本里旧块前只放一次提示；旧条对象带 note 字段；
 * - oldFallback=false 或 maxOldItems=0 → 只返回新条（不附旧条）；
 * - failure 由调用方传入（加载失败 / 超时），原样带出，不影响新条。
 * @param {object} [input]
 * @param {Array<string|{text:string}>} [input.newItems]
 * @param {Array<string|{text:string}>} [input.oldItems]
 * @param {boolean} [input.oldFallback=true]
 * @param {number} [input.maxOldItems=2]
 * @param {object|string|null} [input.failure=null]
 * @returns {{text:string, items:Array, keptOld:Array, dropped:{duplicate:number, truncated:number},
 *   failure:object|string|null, maxOldItems:number}}
 */
export function mergeOldLibrary({
  newItems = [],
  oldItems = [],
  oldFallback = true,
  maxOldItems = DEFAULT_MAX_OLD_ITEMS,
  failure = null,
} = {}) {
  const newList = normalizeList(newItems, 'new');
  const cap = normalizeMaxOldItems(maxOldItems);
  const emptyDropped = { duplicate: 0, truncated: 0 };
  const base = (keptOldList, dropped) => ({
    text: joinMergedText(newList, keptOldList),
    items: [...newList, ...keptOldList],
    keptOld: keptOldList,
    dropped,
    failure,
    maxOldItems: cap,
  });
  if (!oldFallback) return base([], emptyDropped);
  // 0 = 不附旧条并短路：连去重和截断都不做。
  if (cap === 0) return base([], emptyDropped);

  const newTexts = newList.map((item) => item.text);
  const keptOld = [];
  const dropped = { duplicate: 0, truncated: 0 };
  const oldList = Array.isArray(oldItems) ? oldItems : [];
  for (const raw of oldList) {
    const text = textOf(raw);
    if (!text) continue;
    if (isDroppedDuplicate(text, newTexts)) {
      dropped.duplicate += 1;
      continue;
    }
    if (keptOld.length >= cap) {
      dropped.truncated += 1;
      continue;
    }
    keptOld.push(copyItem(raw, 'old', OLD_LIBRARY_NOTE));
  }
  return base(keptOld, dropped);
}

/**
 * 安全调用旧馆加载器：loader 可以是同步函数或返回 Promise 的函数。
 * 抛错 / 拒绝 / 超时 / 返回形状不对都只记 failure，并返回空旧条，不影响新书。
 * loader 为 null / 非函数时视为没有旧馆：{ items: [], failure: null }。
 * @param {Function|null} loader
 * @param {{timeoutMs?:number}} [options] timeoutMs 默认 3000；0 = 不限制；非法回退默认
 * @returns {Promise<{items:Array, failure:null|{kind:'error'|'timeout', message:string}}>}
 */
export async function loadOldLibrarySafely(loader, { timeoutMs = DEFAULT_OLD_TIMEOUT_MS } = {}) {
  if (typeof loader !== 'function') return { items: [], failure: null };
  const rawTimeout = Number(timeoutMs);
  const limit = Number.isFinite(rawTimeout) && rawTimeout >= 0 ? rawTimeout : DEFAULT_OLD_TIMEOUT_MS;
  let timer = null;
  let timedOut = false;

  const work = Promise.resolve()
    .then(() => loader())
    .then((value) => {
      if (Array.isArray(value)) return value;
      if (value && Array.isArray(value.items)) return value.items;
      throw new Error('旧馆加载器返回值不是数组');
    });

  try {
    let items;
    if (limit === 0) {
      items = await work;
    } else {
      items = await Promise.race([
        work,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('旧馆加载超时'));
          }, limit);
        }),
      ]);
    }
    return { items, failure: null };
  } catch (err) {
    const message = err && typeof err.message === 'string' && err.message ? err.message : String(err);
    return { items: [], failure: { kind: timedOut ? 'timeout' : 'error', message } };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * 旧馆兜底入口：按 oldFallback 决定是否加载旧馆，加载失败 / 超时只记 failure，再合并新旧。
 * - oldFallback=false、没有 loader、或 maxOldItems=0 → 直接短路，不调用 loader；
 * - 成功加载后走 mergeOldLibrary（新在前、旧在后、保守去重、上限）；
 * - 返回合并结果，failure 为 null 或 { kind, message }。
 * @param {object} [input]
 * @param {Array<string|{text:string}>} [input.newItems]
 * @param {boolean} [input.oldFallback=true]
 * @param {Function|null} [input.loadOld] 旧馆加载器（同步或异步，返回数组或 { items }）
 * @param {number} [input.maxOldItems=2]
 * @param {number} [input.timeoutMs=3000]
 * @returns {Promise<{text:string, items:Array, keptOld:Array,
 *   dropped:{duplicate:number, truncated:number}, failure:object|null, maxOldItems:number}>}
 */
export async function recallWithOldFallback({
  newItems = [],
  oldFallback = true,
  loadOld = null,
  maxOldItems = DEFAULT_MAX_OLD_ITEMS,
  timeoutMs = DEFAULT_OLD_TIMEOUT_MS,
} = {}) {
  const cap = normalizeMaxOldItems(maxOldItems);
  if (!oldFallback || typeof loadOld !== 'function' || cap === 0) {
    return mergeOldLibrary({
      newItems,
      oldItems: [],
      oldFallback: false,
      maxOldItems: cap,
      failure: null,
    });
  }
  const { items: oldItems, failure } = await loadOldLibrarySafely(loadOld, { timeoutMs });
  return mergeOldLibrary({
    newItems,
    oldItems,
    oldFallback: true,
    maxOldItems: cap,
    failure,
  });
}
