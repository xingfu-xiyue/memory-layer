// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAYER,
  LAYER_LABELS,
  LAYER_SEARCH_ORDER,
  THRESHOLDS,
  DEFAULT_HOT_CAP,
  MS_PER_DAY,
  computeWeight,
  layerOfWeight,
  compareRecords,
  sortRecords,
  buildHotLayer,
  recordsInLayer,
  searchRecords,
  touch,
} from './hot-layer.mjs';

const NOW = '2026-01-10T00:00:00.000Z';
const NOW_MS = Date.parse(NOW);

function daysAgo(days) {
  return new Date(NOW_MS - days * MS_PER_DAY).toISOString();
}

function close(actual, expected, msg) {
  assert.ok(Math.abs(actual - expected) < 1e-12, msg ?? `${actual} != ${expected}`);
}

test('常量：四层、中文名、阈值、默认上限与搜索顺序', () => {
  assert.deepEqual(LAYER, { HOTTEST: 'hottest', HOT: 'hot', COLD: 'cold', FADING: 'fading' });
  assert.deepEqual(LAYER_LABELS, { hottest: '最热层', hot: '热层', cold: '冷层', fading: '快忘了层' });
  assert.deepEqual(THRESHOLDS, { hottest: 0.8, hot: 0.4, cold: 0.15 });
  assert.equal(DEFAULT_HOT_CAP, 120);
  assert.deepEqual(LAYER_SEARCH_ORDER, ['hottest', 'hot', 'cold']);
  assert.ok(!LAYER_SEARCH_ORDER.includes(LAYER.FADING));
});

test('阈值边界：>= 上界，恰好落在 0.8 / 0.4 / 0.15 归上层的闭区间', () => {
  assert.equal(layerOfWeight(1), LAYER.HOTTEST);
  assert.equal(layerOfWeight(0.8), LAYER.HOTTEST);
  assert.equal(layerOfWeight(0.799999), LAYER.HOT);
  assert.equal(layerOfWeight(0.4), LAYER.HOT);
  assert.equal(layerOfWeight(0.399999), LAYER.COLD);
  assert.equal(layerOfWeight(0.15), LAYER.COLD);
  assert.equal(layerOfWeight(0.149999), LAYER.FADING);
  assert.equal(layerOfWeight(0), LAYER.FADING);
  assert.equal(layerOfWeight(NaN), LAYER.FADING);
});

test('遗忘曲线：t 以天计、S = 1 + useCount', () => {
  // t = 1 天，S = 1 → e^-1
  close(computeWeight({ now: NOW_MS, lastTouchedAt: daysAgo(1), useCount: 0 }), Math.exp(-1));
  // useCount = 2 → S = 3；t = 3 天 → e^(-3/3) = e^-1
  close(computeWeight({ now: NOW_MS, lastTouchedAt: daysAgo(3), useCount: 2 }), Math.exp(-3 / 3));
  // 同一时刻 → 1；未来时间按 t = 0 → 1
  assert.equal(computeWeight({ now: NOW_MS, lastTouchedAt: NOW, useCount: 0 }), 1);
  assert.equal(computeWeight({ now: NOW_MS, lastTouchedAt: daysAgo(-1), useCount: 0 }), 1);
  // t 的单位是「天」：1 小时 = 1/24 天
  close(
    computeWeight({ now: NOW_MS, lastTouchedAt: NOW_MS - MS_PER_DAY / 24, useCount: 0 }),
    Math.exp(-(1 / 24))
  );
});

test('算例：useCount=0 时 t = -ln(0.8) ≈ 0.22 天 R 跌到 0.8', () => {
  const t = -Math.log(0.8);
  assert.ok(Math.abs(t - 0.2231435513142097) < 1e-12);
  const r = computeWeight({
    now: NOW_MS,
    lastTouchedAt: NOW_MS - t * MS_PER_DAY,
    useCount: 0,
  });
  close(r, 0.8);
  assert.equal(layerOfWeight(r), LAYER.HOTTEST);
  // 0.22 天还在最热层，0.23 天掉进热层
  assert.equal(layerOfWeight(computeWeight({ now: NOW_MS, lastTouchedAt: daysAgo(0.22), useCount: 0 })), LAYER.HOTTEST);
  assert.equal(layerOfWeight(computeWeight({ now: NOW_MS, lastTouchedAt: daysAgo(0.23), useCount: 0 })), LAYER.HOT);
});

test('时间口径：ISO 字符串、Date、毫秒数结果一致（数字按毫秒解释）', () => {
  const touchedMs = NOW_MS - MS_PER_DAY;
  const touchedISO = new Date(touchedMs).toISOString();
  const a = computeWeight({ now: NOW, lastTouchedAt: touchedISO, useCount: 0 });
  const b = computeWeight({ now: NOW_MS, lastTouchedAt: touchedMs, useCount: 0 });
  const c = computeWeight({ now: new Date(NOW_MS), lastTouchedAt: new Date(touchedMs), useCount: 0 });
  assert.equal(a, b);
  assert.equal(b, c);
  assert.throws(() => computeWeight({ now: 'not-a-time', lastTouchedAt: NOW }), /不是可解析的时间/);
});

test('buildHotLayer：按 useCount 与时间落到四层，只存引用不存原文', () => {
  const view = buildHotLayer({
    now: NOW,
    records: [
      { capsuleId: 'c-hottest', bookId: 'book-a', lastTouchedAt: NOW, useCount: 0, what: '不该出现的原文' },
      { capsuleId: 'c-hot', bookId: 'book-b', lastTouchedAt: daysAgo(2), useCount: 4, feel: '也不该出现' },
      { capsuleId: 'c-cold', bookId: 'book-c', lastTouchedAt: daysAgo(9), useCount: 5 },
      { capsuleId: 'c-fading', bookId: null, lastTouchedAt: daysAgo(21), useCount: 0 },
    ],
  });

  assert.equal(view.now, NOW);
  assert.equal(view.hotCap, DEFAULT_HOT_CAP);
  assert.deepEqual(view.counts, { hottest: 1, hot: 1, cold: 1, fading: 1, total: 4 });
  assert.deepEqual(recordsInLayer(view, LAYER.HOTTEST).map((r) => r.capsuleId), ['c-hottest']);
  assert.deepEqual(recordsInLayer(view, LAYER.HOT).map((r) => r.capsuleId), ['c-hot']);
  assert.deepEqual(recordsInLayer(view, LAYER.COLD).map((r) => r.capsuleId), ['c-cold']);
  assert.deepEqual(recordsInLayer(view, LAYER.FADING).map((r) => r.capsuleId), ['c-fading']);

  const rec = view.records.get('c-hottest');
  close(rec.weight, 1);
  assert.deepEqual(Object.keys(rec).sort(), ['bookId', 'capsuleId', 'lastTouchedAt', 'layer', 'useCount', 'weight']);
  assert.equal('what' in rec, false);
  assert.equal('feel' in rec, false);
  assert.equal(view.records.get('c-hot').layer, LAYER.HOT);
  assert.equal(view.records.get('c-cold').layer, LAYER.COLD);
  assert.equal(view.records.get('c-fading').layer, LAYER.FADING);
});

test('空记录：各层为空、总数为 0；now 必填且记录和 id 校验严格', () => {
  const view = buildHotLayer({ records: [], now: NOW });
  assert.deepEqual(view.counts, { hottest: 0, hot: 0, cold: 0, fading: 0, total: 0 });
  assert.equal(view.records.size, 0);
  assert.deepEqual(view.layers, { hottest: [], hot: [], cold: [], fading: [] });
  assert.deepEqual(searchRecords(view), []);

  assert.throws(() => buildHotLayer({ records: [] }), /now 不是可解析的时间/);
  assert.throws(() => buildHotLayer({ records: [], now: NOW, hotCap: -1 }), /hotCap 必须是 >= 0 的整数/);
  assert.throws(() => buildHotLayer({ records: [], now: NOW, hotCap: 1.5 }), /hotCap 必须是 >= 0 的整数/);
  assert.throws(
    () => buildHotLayer({ now: NOW, records: [{ capsuleId: 'c1', lastTouchedAt: 'bad' }] }),
    /不是可解析的时间/
  );
  assert.throws(
    () => buildHotLayer({
      now: NOW,
      records: [
        { capsuleId: 'c1', lastTouchedAt: NOW },
        { capsuleId: 'c1', lastTouchedAt: NOW },
      ],
    }),
    /capsuleId 重复/
  );
});

test('搜索顺序：最热 → 热 → 冷；快忘了层只保留、不注入、不删', () => {
  const view = buildHotLayer({
    now: NOW,
    records: [
      { capsuleId: 'c-fading', lastTouchedAt: daysAgo(21), useCount: 0 },
      { capsuleId: 'c-cold', lastTouchedAt: daysAgo(9), useCount: 5 },
      { capsuleId: 'c-hot', lastTouchedAt: daysAgo(2), useCount: 4 },
      { capsuleId: 'c-hottest', lastTouchedAt: NOW, useCount: 0 },
    ],
  });
  assert.deepEqual(searchRecords(view).map((r) => r.capsuleId), ['c-hottest', 'c-hot', 'c-cold']);
  assert.equal(view.records.has('c-fading'), true);
  assert.deepEqual(view.layers.fading.map((r) => r.capsuleId), ['c-fading']);
});

test('hotCap：超出「最热 + 热」合并池的记录降到冷层，只移层不删记录', () => {
  const records = ['c1', 'c2', 'c3', 'c4'].map((capsuleId) => ({
    capsuleId,
    bookId: 'book-x',
    lastTouchedAt: NOW,
    useCount: 0,
  }));
  const view = buildHotLayer({ now: NOW, records, hotCap: 2 });
  assert.equal(view.hotCap, 2);
  assert.deepEqual(recordsInLayer(view, LAYER.HOTTEST).map((r) => r.capsuleId), ['c1', 'c2']);
  assert.deepEqual(recordsInLayer(view, LAYER.HOT).map((r) => r.capsuleId), []);
  assert.deepEqual(recordsInLayer(view, LAYER.COLD).map((r) => r.capsuleId), ['c3', 'c4']);
  assert.deepEqual(view.counts, { hottest: 2, hot: 0, cold: 2, fading: 0, total: 4 });
  assert.equal(view.records.size, 4);
  assert.deepEqual(searchRecords(view).map((r) => r.capsuleId), ['c1', 'c2', 'c3', 'c4']);

  // 快忘了层不占 hotCap；hotCap = 0 时最热 / 热也都降到冷层，但记录不丢
  const withFading = buildHotLayer({
    now: NOW,
    hotCap: 1,
    records: [
      { capsuleId: 'f1', lastTouchedAt: NOW, useCount: 0 },
      { capsuleId: 'f2', lastTouchedAt: NOW, useCount: 0 },
      { capsuleId: 'old', lastTouchedAt: daysAgo(21), useCount: 0 },
    ],
  });
  assert.deepEqual(withFading.layers.fading.map((r) => r.capsuleId), ['old']);
  assert.equal(withFading.counts.total, 3);
  assert.equal(withFading.counts.cold, 1);

  const zero = buildHotLayer({ now: NOW, records, hotCap: 0 });
  assert.equal(zero.counts.hottest, 0);
  assert.equal(zero.counts.hot, 0);
  assert.equal(zero.counts.cold, 4);
  assert.equal(zero.records.size, 4);
});

test('touch：useCount +1、lastTouchedAt 重置、回到最热层；不改原记录', () => {
  const old = {
    capsuleId: 'c-old',
    bookId: 'book-x',
    lastTouchedAt: '2025-01-01T00:00:00.000Z',
    useCount: 3,
    weight: 0.001,
    layer: LAYER.FADING,
    what: '原文也不该被带进新记录',
  };
  const before = structuredClone(old);

  const touched = touch(old, NOW);
  assert.deepEqual(old, before);
  assert.deepEqual(Object.keys(touched).sort(), ['bookId', 'capsuleId', 'lastTouchedAt', 'layer', 'useCount', 'weight']);
  assert.equal(touched.capsuleId, 'c-old');
  assert.equal(touched.bookId, 'book-x');
  assert.equal(touched.useCount, 4);
  assert.equal(touched.lastTouchedAt, NOW);
  assert.equal(touched.weight, 1);
  assert.equal(touched.layer, LAYER.HOTTEST);

  const view = buildHotLayer({ now: NOW, records: [touched] });
  const rec = view.records.get('c-old');
  assert.equal(rec.useCount, 4);
  assert.equal(rec.lastTouchedAt, NOW);
  close(rec.weight, 1);
  assert.equal(rec.layer, LAYER.HOTTEST);

  const again = touch(touched, '2026-01-10T01:00:00.000Z');
  assert.equal(again.useCount, 5);
  assert.equal(again.lastTouchedAt, '2026-01-10T01:00:00.000Z');
  assert.equal(again.layer, LAYER.HOTTEST);
  assert.throws(() => touch(old, 'bad-time'), /不是可解析的时间/);
});

test('排序：权重降序 → lastTouchedAt 降序 → capsuleId 升序', () => {
  const sorted = sortRecords([
    { capsuleId: 'b', weight: 0.5, lastTouchedAt: '2026-01-01T00:00:00.000Z' },
    { capsuleId: 'a', weight: 0.5, lastTouchedAt: '2026-01-01T00:00:00.000Z' },
    { capsuleId: 'c', weight: 0.5, lastTouchedAt: '2026-01-02T00:00:00.000Z' },
    { capsuleId: 'd', weight: 0.9, lastTouchedAt: '2025-01-01T00:00:00.000Z' },
  ]);
  assert.deepEqual(sorted.map((r) => r.capsuleId), ['d', 'c', 'a', 'b']);
  assert.equal(compareRecords(sorted[0], sorted[0]), 0);
  assert.equal(sorted[0].weight, 0.9);
  assert.throws(() => sortRecords('not-array'), /records 必须是数组/);
});

test('recordsInLayer 返回副本，改返回值不影响视图', () => {
  const view = buildHotLayer({
    now: NOW,
    records: [
      { capsuleId: 'c1', lastTouchedAt: NOW, useCount: 0 },
      { capsuleId: 'c2', lastTouchedAt: NOW, useCount: 0 },
    ],
  });
  const copy = recordsInLayer(view, LAYER.HOTTEST);
  assert.equal(copy.length, 2);
  copy.pop();
  assert.equal(view.layers.hottest.length, 2);
  assert.throws(() => recordsInLayer(view, 'unknown'), /未知层/);
  assert.throws(() => recordsInLayer(null, LAYER.HOT), /view 无效/);
  assert.throws(() => searchRecords(null), /view 无效/);
});
