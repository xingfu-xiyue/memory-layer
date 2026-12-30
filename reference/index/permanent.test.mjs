// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMANENT_KIND,
  PERMANENT_LAYER,
  DEFAULT_CAP,
  PERMANENT_KEY_WARNING,
  createPermanentMemory,
  add,
  touch,
  remove,
  list,
} from './permanent.mjs';

const AT = '2026-01-01T00:00:00.000Z';

function seed(cap = 10) {
  let store = createPermanentMemory({ cap });
  store = add(store, { id: 'p1', title: '第一件', what: '第一件不能丢的事', at: AT });
  return store;
}

test('常量：kind=secret、强制最热层、默认上限 21、密钥提醒', () => {
  assert.equal(PERMANENT_KIND, 'secret');
  assert.equal(PERMANENT_LAYER, 'hottest');
  assert.equal(DEFAULT_CAP, 21);
  assert.match(PERMANENT_KEY_WARNING, /密码/);
  assert.match(PERMANENT_KEY_WARNING, /API key/);
  assert.equal(createPermanentMemory().cap, 21);
  assert.equal(createPermanentMemory({ cap: 3 }).cap, 3);
  assert.throws(() => createPermanentMemory({ cap: -1 }), /cap 必须是 >= 0 的整数/);
  assert.throws(() => createPermanentMemory({ cap: 1.5 }), /cap 必须是 >= 0 的整数/);
});

test('add：独立记录 kind=secret、不挂书栈、useCount 从 0 起、lastTouchedAt=at', () => {
  const store = createPermanentMemory({ cap: 3 });
  const next = add(store, {
    id: 'p1',
    title: '第一件',
    what: '不能丢的事',
    feel: '重要',
    at: AT,
  });
  assert.notEqual(next, store);
  assert.equal(store.items.length, 0);
  assert.equal(next.items.length, 1);
  const rec = next.items[0];
  assert.equal(rec.id, 'p1');
  assert.equal(rec.kind, 'secret');
  assert.equal(rec.title, '第一件');
  assert.equal(rec.what, '不能丢的事');
  assert.equal(rec.feel, '重要');
  assert.equal(rec.at, AT);
  assert.equal(rec.lastTouchedAt, AT);
  assert.equal(rec.useCount, 0);
  assert.equal(rec.layer, 'hottest');
  assert.equal('bookId' in rec, false);
  assert.equal('bookStack' in rec, false);
});

test('add：title / feel 可省略，at 支持 ISO / Date / 毫秒并归一化为 ISO', () => {
  const store = createPermanentMemory({ cap: 3 });
  const ms = Date.parse('2026-02-03T04:05:06.000Z');
  let next = add(store, { id: 'a', what: 'a', at: ms });
  next = add(next, { id: 'b', what: 'b', at: new Date(ms) });
  assert.equal(next.items[0].title, '');
  assert.equal(next.items[0].feel, '');
  assert.equal(next.items[0].at, '2026-02-03T04:05:06.000Z');
  assert.equal(next.items[1].at, '2026-02-03T04:05:06.000Z');
});

test('add 校验：重复 id、空 id、空 what、坏 at 都拒写，且不改原 store', () => {
  const store = seed();
  const before = structuredClone(store);
  assert.throws(() => add(store, { id: 'p1', what: '重复', at: AT }), /id 已存在/);
  assert.throws(() => add(store, { id: '', what: 'x', at: AT }), /id 必须是非空字符串/);
  assert.throws(() => add(store, { id: 'p2', what: '   ', at: AT }), /what 必须是非空字符串/);
  assert.throws(() => add(store, { id: 'p2', what: 'x', at: 'bad' }), /不是可解析的时间/);
  assert.throws(() => add(store, { id: 'p2', what: 'x' }), /不是可解析的时间/);
  assert.deepEqual(store, before);
});

test('cap 满：拒写不压缩、不淘汰已有记录；remove 后空出位置可再写', () => {
  let store = createPermanentMemory({ cap: 2 });
  store = add(store, { id: 'p1', what: '第一条', at: '2026-01-01T00:00:00.000Z' });
  store = add(store, { id: 'p2', what: '第二条', at: '2026-01-02T00:00:00.000Z' });
  assert.deepEqual(list(store).map((r) => r.id), ['p2', 'p1']);

  const before = structuredClone(store);
  assert.throws(
    () => add(store, { id: 'p3', what: '第三条', at: '2026-01-03T00:00:00.000Z' }),
    /固定区已满/
  );
  assert.deepEqual(store, before);
  assert.deepEqual(list(store).map((r) => r.id), ['p2', 'p1']);

  const afterRemove = remove(store, 'p1');
  assert.equal(list(afterRemove).length, 1);
  const afterAdd = add(afterRemove, { id: 'p3', what: '第三条', at: '2026-01-03T00:00:00.000Z' });
  assert.deepEqual(list(afterAdd).map((r) => r.id), ['p3', 'p2']);
});

test('touch：useCount +1、lastTouchedAt 重置、仍在最热层；不改原 store', () => {
  let store = add(createPermanentMemory({ cap: 3 }), {
    id: 'p1',
    title: '第一件',
    what: '被提起的事',
    at: '2020-01-01T00:00:00.000Z',
  });
  const before = structuredClone(store);
  const now = '2026-01-10T00:00:00.000Z';
  const next = touch(store, 'p1', now);

  assert.deepEqual(store, before);
  assert.equal(next.items[0].useCount, 1);
  assert.equal(next.items[0].lastTouchedAt, now);
  assert.equal(next.items[0].layer, 'hottest');
  assert.equal(next.items[0].at, '2020-01-01T00:00:00.000Z');

  const twice = touch(next, 'p1', '2026-01-11T00:00:00.000Z');
  assert.equal(twice.items[0].useCount, 2);
  assert.equal(twice.items[0].lastTouchedAt, '2026-01-11T00:00:00.000Z');
  assert.equal(twice.items[0].layer, 'hottest');

  assert.throws(() => touch(store, 'missing', now), /不存在/);
  assert.throws(() => touch(store, '', now), /touch 需要 id/);
  assert.throws(() => touch(store, 'p1', 'bad'), /不是可解析的时间/);
});

test('永不自动降层 / 永不自动淘汰：老记录仍在最热层，touch 不删别的条目', () => {
  let store = createPermanentMemory({ cap: 2 });
  store = add(store, { id: 'ancient', what: '很久以前的事', at: '2000-01-01T00:00:00.000Z' });
  store = add(store, { id: 'recent', what: '最近的事', at: '2026-01-01T00:00:00.000Z' });
  const touched = touch(store, 'recent', '2027-01-01T00:00:00.000Z');
  const rows = list(touched);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.id), ['recent', 'ancient']);
  assert.ok(rows.every((r) => r.layer === 'hottest'));
  assert.ok(rows.every((r) => r.kind === 'secret'));
  // 别的条目不会因为 touch 或时间久被删掉
  assert.equal(rows.find((r) => r.id === 'ancient').useCount, 0);
});

test('remove：只有显式调用才删，删指定条目，返回新 store', () => {
  let store = createPermanentMemory({ cap: 3 });
  store = add(store, { id: 'p1', what: '一', at: AT });
  store = add(store, { id: 'p2', what: '二', at: AT });
  store = add(store, { id: 'p3', what: '三', at: AT });
  const before = structuredClone(store);
  const next = remove(store, 'p2');
  assert.deepEqual(store, before);
  assert.equal(next.items.length, 2);
  assert.deepEqual(list(next).map((r) => r.id), ['p1', 'p3']);
  assert.equal(next.cap, store.cap);
  assert.throws(() => remove(store, 'missing'), /不存在/);
  assert.throws(() => remove(store, ''), /remove 需要 id/);
});

test('排序：useCount 降序 → lastTouchedAt 降序 → id 升序', () => {
  let store = createPermanentMemory({ cap: 10 });
  store = add(store, { id: 'a', what: 'a', at: '2026-01-01T00:00:00.000Z' });
  store = add(store, { id: 'b', what: 'b', at: '2026-01-02T00:00:00.000Z' });
  store = add(store, { id: 'c', what: 'c', at: '2026-01-03T00:00:00.000Z' });
  store = add(store, { id: 'd', what: 'd', at: '2026-01-01T00:00:00.000Z' });

  // 次数都为 0：lastTouchedAt 新的在前；同时间按 id 升序
  assert.deepEqual(list(store).map((r) => r.id), ['c', 'b', 'a', 'd']);

  // touch a 一次 → a 次数最多，排最前
  store = touch(store, 'a', '2026-01-04T00:00:00.000Z');
  assert.deepEqual(list(store).map((r) => r.id), ['a', 'c', 'b', 'd']);

  // touch b 一次 → b 和 a 同为 1 次，b 的 lastTouchedAt 更新 → b 在前
  store = touch(store, 'b', '2026-01-05T00:00:00.000Z');
  assert.deepEqual(list(store).map((r) => r.id), ['b', 'a', 'c', 'd']);

  // b 再被提起一次 → 次数 2，继续在最前
  store = touch(store, 'b', '2026-01-06T00:00:00.000Z');
  assert.deepEqual(list(store).map((r) => r.id), ['b', 'a', 'c', 'd']);
});

test('排序并列：次数和 lastTouchedAt 都相同时按 id 升序', () => {
  let store = createPermanentMemory({ cap: 5 });
  store = add(store, { id: 'y', what: 'y', at: '2026-01-01T00:00:00.000Z' });
  store = add(store, { id: 'x', what: 'x', at: '2026-01-01T00:00:00.000Z' });
  const now = '2026-01-02T00:00:00.000Z';
  store = touch(store, 'y', now);
  store = touch(store, 'x', now);
  assert.deepEqual(list(store).map((r) => r.id), ['x', 'y']);
});

test('list 返回副本：改返回的数组或记录不影响 store；空 store 返回 []', () => {
  let store = seed();
  const rows = list(store);
  rows[0].what = '被外面改了';
  rows.push({ id: 'fake' });
  assert.equal(store.items.length, 1);
  assert.equal(store.items[0].what, '第一件不能丢的事');
  assert.deepEqual(list(createPermanentMemory()), []);
});

test('store 校验：非法 store 直接报错', () => {
  assert.throws(() => list(null), /store 无效/);
  assert.throws(() => add({}, { id: 'p1', what: 'x', at: AT }), /store 无效/);
  assert.throws(() => add({ cap: 1, items: 'not-array' }, { id: 'p1', what: 'x', at: AT }), /store 无效/);
  assert.throws(() => touch({}, 'p1', AT), /store 无效/);
  assert.throws(() => remove({}, 'p1'), /store 无效/);
});
