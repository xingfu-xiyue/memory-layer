// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OLD_LIBRARY_NOTE,
  loadOldLibrarySafely,
  mergeOldLibrary,
  normalizeMaxOldItems,
  recallWithOldFallback,
} from './old-library.mjs';

test('新旧同查合并：新在前、旧在后，旧条块前附提示文本', () => {
  const merged = mergeOldLibrary({
    newItems: ['新条一', '新条二'],
    oldItems: ['旧馆甲', '旧馆乙'],
  });
  assert.deepEqual(
    merged.items.map((item) => [item.source, item.text]),
    [
      ['new', '新条一'],
      ['new', '新条二'],
      ['old', '旧馆甲'],
      ['old', '旧馆乙'],
    ]
  );
  assert.equal(
    merged.text,
    `新条一\n新条二\n\n${OLD_LIBRARY_NOTE}\n旧馆甲\n旧馆乙`
  );
  assert.equal(merged.keptOld[0].note, OLD_LIBRARY_NOTE);
  assert.equal(merged.keptOld[1].note, OLD_LIBRARY_NOTE);
  assert.ok(merged.text.indexOf('新条二') < merged.text.indexOf(OLD_LIBRARY_NOTE));
  assert.ok(merged.text.indexOf(OLD_LIBRARY_NOTE) < merged.text.indexOf('旧馆甲'));
  assert.equal(merged.dropped.duplicate, 0);
  assert.equal(merged.dropped.truncated, 0);
  assert.equal(merged.failure, null);
});

test('精确去重：旧条与新条一字不差才丢旧', () => {
  const merged = mergeOldLibrary({
    newItems: ['周报改成周四发送', '客厅的灯换成暖光'],
    oldItems: ['周报改成周四发送', '周报改成周五发送'],
  });
  assert.deepEqual(merged.keptOld.map((item) => item.text), ['周报改成周五发送']);
  assert.equal(merged.dropped.duplicate, 1);
});

test('前缀去重：旧条是较短一方且是新条前缀 → 丢旧；其它相似不丢', () => {
  const merged = mergeOldLibrary({
    newItems: ['周报改成周四发送'],
    oldItems: [
      '周报改成周四发送', // 精确相等 → 丢
      '周报改成周四', // 旧条较短且是新条前缀 → 丢
      '周报改成周四发送，记得抄送老板', // 新条是旧条前缀（旧更长）→ 保留
      '改成周四发送', // 子串但不是前缀 → 保留
      '周报改到周四发送', // 只差一个字 → 保留
    ],
    maxOldItems: 5,
  });
  assert.deepEqual(merged.keptOld.map((item) => item.text), [
    '周报改成周四发送，记得抄送老板',
    '改成周四发送',
    '周报改到周四发送',
  ]);
  assert.equal(merged.dropped.duplicate, 2);
});

test('前缀去重边界：新条更短时丢旧条（旧是短前缀），旧条更短时保留旧条', () => {
  // 旧条「周报」较短且是新条「周报改成周四发送」的前缀 → 丢旧
  const drop = mergeOldLibrary({
    newItems: ['周报改成周四发送'],
    oldItems: ['周报'],
  });
  assert.deepEqual(drop.keptOld, []);
  assert.equal(drop.dropped.duplicate, 1);

  // 新条「周报」更短（新条是旧条前缀）→ 保留旧条剩余信息
  const keep = mergeOldLibrary({
    newItems: ['周报'],
    oldItems: ['周报改成周四发送'],
  });
  assert.deepEqual(keep.keptOld.map((item) => item.text), ['周报改成周四发送']);
  assert.equal(keep.dropped.duplicate, 0);
});

test('旧条上限默认 2；可配置；非法回退 2；0 = 不附旧条并短路', () => {
  const oldItems = ['旧馆甲', '旧馆乙', '旧馆丙', '旧馆丁'];
  const merged = mergeOldLibrary({ newItems: ['新条'], oldItems });
  assert.deepEqual(merged.keptOld.map((item) => item.text), ['旧馆甲', '旧馆乙']);
  assert.equal(merged.dropped.truncated, 2);

  const three = mergeOldLibrary({ newItems: ['新条'], oldItems, maxOldItems: 3 });
  assert.deepEqual(three.keptOld.map((item) => item.text), ['旧馆甲', '旧馆乙', '旧馆丙']);

  assert.equal(normalizeMaxOldItems(-1), 2);
  assert.equal(normalizeMaxOldItems(1.5), 2);
  assert.equal(normalizeMaxOldItems('x'), 2);
  assert.equal(normalizeMaxOldItems(0), 0);

  const zero = mergeOldLibrary({ newItems: ['新条'], oldItems, maxOldItems: 0 });
  assert.equal(zero.keptOld.length, 0);
  assert.deepEqual(zero.items.map((item) => item.text), ['新条']);
  assert.equal(zero.text, '新条');
  assert.deepEqual(zero.dropped, { duplicate: 0, truncated: 0 });
  assert.equal(zero.failure, null);
});

test('oldFallback=false 与 maxOldItems=0 都短路：不调用旧馆加载器', async () => {
  let calls = 0;
  const loadOld = () => {
    calls += 1;
    return ['旧馆甲'];
  };

  const off = await recallWithOldFallback({ newItems: ['新条'], oldFallback: false, loadOld });
  assert.equal(calls, 0);
  assert.equal(off.text, '新条');
  assert.equal(off.failure, null);

  const zero = await recallWithOldFallback({ newItems: ['新条'], loadOld, maxOldItems: 0 });
  assert.equal(calls, 0);
  assert.equal(zero.text, '新条');
  assert.equal(zero.items.length, 1);
});

test('旧馆加载失败：只记 failure，新条照常返回、不附旧馆提示', async () => {
  const failed = await recallWithOldFallback({
    newItems: ['新条一', '新条二'],
    loadOld: () => {
      throw new Error('旧馆坏了');
    },
  });
  assert.deepEqual(failed.items.map((item) => item.text), ['新条一', '新条二']);
  assert.equal(failed.keptOld.length, 0);
  assert.equal(failed.failure.kind, 'error');
  assert.equal(failed.failure.message, '旧馆坏了');
  assert.equal(failed.text, '新条一\n新条二');
  assert.equal(failed.text.includes(OLD_LIBRARY_NOTE), false);

  const badShape = await loadOldLibrarySafely(() => ({ nope: true }));
  assert.deepEqual(badShape.items, []);
  assert.equal(badShape.failure.kind, 'error');

  const rejected = await loadOldLibrarySafely(async () => {
    throw new Error('网络失败');
  });
  assert.deepEqual(rejected.items, []);
  assert.equal(rejected.failure.kind, 'error');
  assert.equal(rejected.failure.message, '网络失败');
});

test('旧馆加载超时：只记 timeout，新条照常返回', async () => {
  const timedOut = await loadOldLibrarySafely(() => new Promise(() => {}), { timeoutMs: 20 });
  assert.deepEqual(timedOut.items, []);
  assert.equal(timedOut.failure.kind, 'timeout');

  const merged = await recallWithOldFallback({
    newItems: ['新条'],
    loadOld: () => new Promise(() => {}),
    timeoutMs: 20,
  });
  assert.equal(merged.failure.kind, 'timeout');
  assert.deepEqual(merged.items.map((item) => item.text), ['新条']);
  assert.equal(merged.text, '新条');
});

test('异步加载成功：旧条去重、上限、顺序和提示都生效', async () => {
  const merged = await recallWithOldFallback({
    newItems: ['周报改成周四发送'],
    loadOld: async () => ['周报改成周四发送', '旧馆另一条', '旧馆第三条', '旧馆第四条'],
  });
  assert.deepEqual(merged.keptOld.map((item) => item.text), ['旧馆另一条', '旧馆第三条']);
  assert.equal(merged.dropped.duplicate, 1);
  assert.equal(merged.dropped.truncated, 1);
  assert.equal(merged.failure, null);
  assert.equal(
    merged.text,
    `周报改成周四发送\n\n${OLD_LIBRARY_NOTE}\n旧馆另一条\n旧馆第三条`
  );
});

test('纯函数：不改传入的条目对象；支持字符串与 { text } 两种形状', () => {
  const newItem = { text: '新条', extra: 1 };
  const oldItem = { text: '旧馆甲', extra: 2 };
  const newItems = [newItem];
  const oldItems = [oldItem, '旧馆乙', '', '   '];
  const merged = mergeOldLibrary({ newItems, oldItems });
  assert.deepEqual(merged.items.map((item) => item.text), ['新条', '旧馆甲', '旧馆乙']);
  assert.equal(merged.items[0].extra, 1);
  assert.equal(merged.items[1].extra, 2);
  assert.equal(newItem.source, undefined);
  assert.equal(oldItem.note, undefined);
  assert.deepEqual(newItems, [newItem]);
  assert.deepEqual(oldItems, [oldItem, '旧馆乙', '', '   ']);
});
