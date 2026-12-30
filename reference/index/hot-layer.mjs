// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/index/hot-layer.mjs
// 热层与衰减（docs/03-记忆.md §5.3）的确定性参考实现。
//
// 口径：
// - 四层：最热层 hottest / 热层 hot / 冷层 cold / 快忘了层 fading；
// - 遗忘曲线 R = e^(-t/S)：t 的单位为天，S = 1 + useCount；
// - 阈值 0.8 / 0.4 / 0.15，闭区间取上界：
//   R >= 0.8 最热层，R >= 0.4 热层，R >= 0.15 冷层，其余快忘了层；
// - hotCap（默认 120）是「最热层 + 热层」合并池的上限：超出时按权重排序把尾部降到冷层，
//   只改层位、不删记录；
// - 层里只存引用记录 {capsuleId, bookId, lastTouchedAt, useCount}（另加派生 weight / layer），
//   不复制 what / feel 等原文；
// - 搜索顺序：最热层 → 热层 → 冷层；快忘了层只保留、不注入（本模块不删任何记录）；
// - 被呼应（touch）时 useCount + 1、lastTouchedAt 重置为 now，并立即回到最热层。
//
// 时间口径：now / lastTouchedAt 由调用方传入，本模块不读系统时钟；
// 接受 ISO 8601 字符串、Date 或毫秒时间戳（number）。
// 数字一律按「毫秒」解释（不按秒）；推荐传 ISO 字符串或毫秒数。
// 未来的 lastTouchedAt（t < 0）按 t = 0 处理，权重为 1。
//
// 约定：buildHotLayer / touch 返回新数据，不修改传入的 records。

export const LAYER = Object.freeze({
  HOTTEST: 'hottest',
  HOT: 'hot',
  COLD: 'cold',
  FADING: 'fading',
});

export const LAYER_LABELS = Object.freeze({
  hottest: '最热层',
  hot: '热层',
  cold: '冷层',
  fading: '快忘了层',
});

export const THRESHOLDS = Object.freeze({ hottest: 0.8, hot: 0.4, cold: 0.15 });
export const DEFAULT_HOT_CAP = 120;
export const S0 = 1;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** 搜索 / 注入顺序：从热到冷；快忘了层不在其中（只保留、不注入）。 */
export const LAYER_SEARCH_ORDER = Object.freeze([LAYER.HOTTEST, LAYER.HOT, LAYER.COLD]);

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
  throw new Error(`hot-layer: ${label} 不是可解析的时间（可用 ISO 字符串、Date 或毫秒数）：${JSON.stringify(value)}`);
}

function toISO(value, label) {
  return new Date(toMs(value, label)).toISOString();
}

function normalizeUseCount(value) {
  if (value === undefined || value === null) return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const floored = Math.floor(n);
  return floored > 0 ? floored : 0;
}

function normalizeHotCap(value) {
  if (value === undefined || value === null) return DEFAULT_HOT_CAP;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`hot-layer: hotCap 必须是 >= 0 的整数：${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * 遗忘曲线 R = e^(-t/S)。t 以天计，S = S0 + useCount（S0 = 1）。
 * 非法 weight 由调用方处理；这里对非法时间直接抛错，避免悄悄算成 0。
 */
export function computeWeight({ now, lastTouchedAt, useCount = 0 } = {}) {
  const nowMs = toMs(now, 'now');
  const touchedMs = toMs(lastTouchedAt, 'lastTouchedAt');
  const s = S0 + normalizeUseCount(useCount);
  const tDays = Math.max(0, (nowMs - touchedMs) / MS_PER_DAY);
  const r = Math.exp(-tDays / s);
  if (!Number.isFinite(r)) return 0;
  return Math.min(1, Math.max(0, r));
}

/** 按阈值把权重映成层位（闭区间取上界；非法权重 → 快忘了层）。 */
export function layerOfWeight(weight, thresholds = THRESHOLDS) {
  const w = Number(weight);
  if (!Number.isFinite(w)) return LAYER.FADING;
  const th = thresholds && typeof thresholds === 'object' ? thresholds : THRESHOLDS;
  if (w >= th.hottest) return LAYER.HOTTEST;
  if (w >= th.hot) return LAYER.HOT;
  if (w >= th.cold) return LAYER.COLD;
  return LAYER.FADING;
}

/**
 * 记录的稳定排序：权重降序 → lastTouchedAt 降序（新的在前）→ capsuleId 升序。
 * 纯函数，不改入参。
 */
export function compareRecords(a, b) {
  const wa = Number.isFinite(a?.weight) ? a.weight : 0;
  const wb = Number.isFinite(b?.weight) ? b.weight : 0;
  if (wb !== wa) return wb - wa;

  let ta = 0;
  let tb = 0;
  try { ta = toMs(a?.lastTouchedAt, 'a.lastTouchedAt'); } catch { ta = 0; }
  try { tb = toMs(b?.lastTouchedAt, 'b.lastTouchedAt'); } catch { tb = 0; }
  if (tb !== ta) return tb - ta;

  const ia = String(a?.capsuleId ?? '');
  const ib = String(b?.capsuleId ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/** 返回排序后的记录副本数组，不改入参。 */
export function sortRecords(records) {
  if (!Array.isArray(records)) throw new Error('hot-layer: records 必须是数组');
  return [...records].sort(compareRecords);
}

function buildRecord(input, nowMs) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('hot-layer: 每条记录必须是对象');
  }
  const capsuleId = input.capsuleId;
  if (typeof capsuleId !== 'string' || capsuleId.trim() === '') {
    throw new Error('hot-layer: 记录缺少 capsuleId（非空字符串）');
  }
  const bookId = input.bookId === undefined || input.bookId === null ? null : input.bookId;
  if (bookId !== null && typeof bookId !== 'string') {
    throw new Error(`hot-layer: ${capsuleId} 的 bookId 必须是字符串或 null`);
  }
  const touchedMs = toMs(input.lastTouchedAt, `${capsuleId}.lastTouchedAt`);
  const useCount = normalizeUseCount(input.useCount);
  const weight = computeWeight({ now: nowMs, lastTouchedAt: touchedMs, useCount });
  return {
    capsuleId,
    bookId,
    lastTouchedAt: new Date(touchedMs).toISOString(),
    useCount,
    weight,
    layer: layerOfWeight(weight),
  };
}

/**
 * 纯函数：按引用记录算出当前热层视图（不写盘、不读时钟）。
 *
 * @param {object} opts
 * @param {Array<{capsuleId:string, bookId?:string|null, lastTouchedAt:any, useCount?:number}>} opts.records
 * @param {any} opts.now 必填；调用方给出的固定时刻（ISO / Date / 毫秒）
 * @param {number} [opts.hotCap=120] 最热层 + 热层合并池上限
 * @returns {{
 *   now: string,
 *   hotCap: number,
 *   thresholds: typeof THRESHOLDS,
 *   records: Map<string, object>,
 *   layers: {hottest: object[], hot: object[], cold: object[], fading: object[]},
 *   counts: {hottest: number, hot: number, cold: number, fading: number, total: number},
 * }}
 */
export function buildHotLayer({ records = [], now, hotCap = DEFAULT_HOT_CAP } = {}) {
  const nowMs = toMs(now, 'now');
  const cap = normalizeHotCap(hotCap);
  if (!Array.isArray(records)) throw new Error('hot-layer: records 必须是数组');

  const seen = new Set();
  const all = records.map((input) => {
    const rec = buildRecord(input, nowMs);
    if (seen.has(rec.capsuleId)) {
      throw new Error(`hot-layer: capsuleId 重复：${rec.capsuleId}`);
    }
    seen.add(rec.capsuleId);
    return rec;
  });

  // hotCap：只约束「最热层 + 热层」合并池；尾部降到冷层，记录本身保留。
  const pool = all
    .filter((rec) => rec.layer === LAYER.HOTTEST || rec.layer === LAYER.HOT)
    .sort(compareRecords);
  for (let i = cap; i < pool.length; i += 1) {
    pool[i].layer = LAYER.COLD;
  }

  const layers = { hottest: [], hot: [], cold: [], fading: [] };
  for (const rec of all) layers[rec.layer].push(rec);
  for (const key of Object.keys(layers)) layers[key].sort(compareRecords);

  const byId = new Map(all.map((rec) => [rec.capsuleId, rec]));
  return {
    now: new Date(nowMs).toISOString(),
    hotCap: cap,
    thresholds: THRESHOLDS,
    records: byId,
    layers,
    counts: {
      hottest: layers.hottest.length,
      hot: layers.hot.length,
      cold: layers.cold.length,
      fading: layers.fading.length,
      total: all.length,
    },
  };
}

/** 取某一层的记录（已按 compareRecords 排序）；返回副本，不改视图。 */
export function recordsInLayer(view, layer) {
  if (!view || typeof view !== 'object' || !view.layers) {
    throw new Error('hot-layer: view 无效（先用 buildHotLayer 构造）');
  }
  if (!Object.prototype.hasOwnProperty.call(view.layers, layer)) {
    throw new Error(`hot-layer: 未知层：${String(layer)}`);
  }
  return [...view.layers[layer]];
}

/**
 * 搜索 / 注入顺序：最热层 → 热层 → 冷层（层内按 compareRecords 排序）。
 * 快忘了层不参与注入，记录仍然保留在 view.records / view.layers.fading 里。
 */
export function searchRecords(view) {
  if (!view || typeof view !== 'object' || !view.layers) {
    throw new Error('hot-layer: view 无效（先用 buildHotLayer 构造）');
  }
  const out = [];
  for (const layer of LAYER_SEARCH_ORDER) out.push(...view.layers[layer]);
  return out;
}

/**
 * 被呼应：返回一条新记录（useCount + 1、lastTouchedAt = now、weight = 1、layer = 最热层）。
 * 不修改传入的 record；bookId / capsuleId 保留。
 */
export function touch(record, now) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('hot-layer: touch 需要一条记录');
  }
  const capsuleId = record.capsuleId;
  if (typeof capsuleId !== 'string' || capsuleId.trim() === '') {
    throw new Error('hot-layer: touch 的记录缺少 capsuleId（非空字符串）');
  }
  const bookId = record.bookId === undefined || record.bookId === null ? null : record.bookId;
  if (bookId !== null && typeof bookId !== 'string') {
    throw new Error(`hot-layer: ${capsuleId} 的 bookId 必须是字符串或 null`);
  }
  const lastTouchedAt = toISO(now, 'now');
  return {
    capsuleId,
    bookId,
    lastTouchedAt,
    useCount: normalizeUseCount(record.useCount) + 1,
    weight: 1,
    layer: LAYER.HOTTEST,
  };
}
