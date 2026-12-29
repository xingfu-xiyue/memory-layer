// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, validateMemory, appendCapsule, linkBooks, getTopCapsule } from './memory.mjs';
import { loadMemory, saveMemory } from './store.mjs';

const bookWeekly = { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft', proximity: 2 };
const c1 = { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12', tags: ['周报', '周五'], importance: 0.6 };
const c2 = { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18', tags: ['周报', '周四'], importance: 0.8 };

function twoBooks() {
  let m = emptyMemory();
  m = appendCapsule(m, { book: bookWeekly, capsule: c1 });
  m = appendCapsule(m, {
    book: { id: 'book-other', title: '另一本示例书', shelf: '手/other' },
    capsule: { id: 'o1', at: '2026-01-03', what: '另一件事', ref: 'session-demo#20' },
  });
  return m;
}

test('emptyMemory 通过校验', () => {
  assert.deepEqual(validateMemory(emptyMemory()), { ok: true, errors: [] });
});

test('examples/minimal/memory.json 通过本模块校验', () => {
  const sample = JSON.parse(
    fs.readFileSync(new URL('../../examples/minimal/memory.json', import.meta.url), 'utf8')
  );
  assert.deepEqual(validateMemory(sample), { ok: true, errors: [] });
});

test('appendCapsule：新胶囊放栈顶，旧顶标 superseded + 已完成', () => {
  let m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  assert.deepEqual(m.books[0].stack, ['c1']);
  assert.equal(m.books[0].top, 'c1');
  assert.equal(m.capsules[0].status, 'active');
  assert.equal(m.capsules[0].nodeState, '未完成');
  assert.equal(m.capsules[0].bookId, 'book-weekly');

  m = appendCapsule(m, { book: { id: 'book-weekly' }, capsule: c2 });
  assert.deepEqual(m.books[0].stack, ['c2', 'c1']);
  assert.equal(m.books[0].top, 'c2');
  const oldTop = m.capsules.find((c) => c.id === 'c1');
  const newTop = m.capsules.find((c) => c.id === 'c2');
  assert.equal(oldTop.status, 'superseded');
  assert.equal(oldTop.nodeState, '已完成');
  assert.equal(newTop.status, 'active');
  assert.equal(newTop.nodeState, '未完成');
  assert.deepEqual(validateMemory(m), { ok: true, errors: [] });
  assert.equal(getTopCapsule(m, 'book-weekly').id, 'c2');
});

test('appendCapsule 返回新对象，不修改传入的 memory', () => {
  const before = emptyMemory();
  const after = appendCapsule(before, { book: bookWeekly, capsule: c1 });
  assert.equal(before.books.length, 0);
  assert.equal(before.capsules.length, 0);
  assert.equal(after.books.length, 1);
  assert.equal(after.capsules.length, 1);
});

test('appendCapsule 复制 tags 与 ref 对象：改入参不影响快照', () => {
  const tags = ['周报'];
  const ref = { sessionId: 's1', msgFrom: 1, msgTo: 2 };
  const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, tags, ref } });
  tags.push('后来改的');
  ref.sessionId = '改了';
  const cap = m.capsules[0];
  assert.deepEqual(cap.tags, ['周报']);
  assert.equal(cap.ref.sessionId, 's1');
});

test('appendCapsule 拒绝：待定、重复 id、新书缺 title', () => {
  assert.throws(
    () => appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, nodeState: '待定' } }),
    /待定/
  );
  const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  assert.throws(
    () => appendCapsule(m, { book: { id: 'book-weekly' }, capsule: { ...c2, nodeState: '已完成' } }),
    /只能是「未完成」/
  );
  assert.equal(m.capsules.find((c) => c.id === 'c1').status, 'active');
  assert.throws(() => appendCapsule(m, { book: { id: 'book-weekly' }, capsule: { ...c2, id: 'c1' } }), /重复/);
  assert.throws(() => appendCapsule(emptyMemory(), { book: { id: 'book-x' }, capsule: c1 }), /book\.title/);
});

test('validateMemory 抓坏结构', () => {
  const withBad = (mutate) => {
    let m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    mutate(m);
    return validateMemory(m);
  };
  assert.equal(withBad((m) => { m.books[0].top = 'nope'; }).ok, false);
  assert.equal(withBad((m) => { m.capsules[0].status = 'weird'; }).ok, false);
  assert.equal(withBad((m) => { m.capsules[0].bookId = 'book-other'; }).ok, false);
  assert.equal(withBad((m) => { delete m.capsules[0].ref; }).ok, false);
  assert.equal(withBad((m) => { m.capsules[0].at = ''; }).ok, false);
  assert.equal(withBad((m) => { m.capsules[0].ref = { nested: new Date(0) }; }).ok, false);
});

test('validateMemory 拒绝无法无损放进 JSON 的 ref：稀疏数组、Symbol 键、不可枚举属性、访问器、-0、数组子类', () => {
  const withRef = (ref) => {
    let m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    m.capsules[0].ref = ref;
    return validateMemory(m);
  };
  const sparse = [];
  sparse.length = 1;
  assert.equal(withRef({ nested: sparse }).ok, false);

  assert.equal(withRef({ [Symbol('hidden')]: 1 }).ok, false);

  const hidden = { visible: 1 };
  Object.defineProperty(hidden, 'hidden', { value: 2, enumerable: false });
  assert.equal(withRef(hidden).ok, false);

  let reads = 0;
  const getter = { get x() { return reads++ === 0 ? 1 : undefined; } };
  assert.equal(withRef(getter).ok, false);
  assert.equal(reads, 0); // 校验不得执行 getter

  assert.equal(withRef({ n: -0 }).ok, false);

  const withExtra = [1];
  withExtra.extra = 2;
  assert.equal(withRef({ nested: withExtra }).ok, false);
  const withArraySymbol = [1];
  withArraySymbol[Symbol('k')] = 2;
  assert.equal(withRef({ nested: withArraySymbol }).ok, false);
  class ArrayWithToJSON extends Array { toJSON() { return []; } }
  assert.equal(withRef({ nested: ArrayWithToJSON.from([1]) }).ok, false);

  // 对照：正常的嵌套 JSON 仍通过
  assert.equal(withRef({ nested: ['ok', { n: 1 }] }).ok, true);
});

test('appendCapsule 拒绝无法无损放进 JSON 的 ref 对象', () => {
  const sparse = [];
  sparse.length = 1;
  assert.throws(
    () => appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, ref: { nested: sparse } } }),
    /ref/
  );
  const hidden = { visible: 1 };
  Object.defineProperty(hidden, 'hidden', { value: 2, enumerable: false });
  assert.throws(
    () => appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, ref: hidden } }),
    /ref/
  );
  assert.throws(
    () => appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, ref: { [Symbol('x')]: 1 } } }),
    /ref/
  );
  let reads = 0;
  const getter = { get x() { return reads++ === 0 ? 1 : undefined; } };
  assert.throws(
    () => appendCapsule(emptyMemory(), { book: bookWeekly, capsule: { ...c1, ref: getter } }),
    /ref/
  );
  assert.equal(reads, 0); // 入栈前校验不得执行 getter
});

test('同一本书不能有两个 active 胶囊', () => {
  let m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  m = appendCapsule(m, { book: { id: 'book-weekly' }, capsule: c2 });
  m.capsules.find((c) => c.id === 'c1').status = 'active';
  const result = validateMemory(m);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes('多个 active')));
});

test('linkBooks：添加、重复写=更新、目标不存在报错', () => {
  let m = twoBooks();
  m = linkBooks(m, 'book-weekly', { toBookId: 'book-other', kind: 'related', weight: 1, why: '相关', createdAt: '2026-01-01T00:00:00Z' });
  assert.equal(m.books.find((b) => b.id === 'book-weekly').links.length, 1);
  assert.equal(m.books.find((b) => b.id === 'book-weekly').links[0].createdAt, '2026-01-01T00:00:00Z');
  m = linkBooks(m, 'book-weekly', { toBookId: 'book-other', kind: 'related', weight: 2, why: '更新' });
  const links = m.books.find((b) => b.id === 'book-weekly').links;
  assert.equal(links.length, 1);
  assert.equal(links[0].weight, 2);
  assert.equal(links[0].createdAt, '2026-01-01T00:00:00Z'); // 更新时没给就保留旧值
  assert.throws(() => linkBooks(m, 'book-weekly', { toBookId: 'missing' }), /找不到目标书/);
});

test('linkBooks：不传 createdAt 时不自动生成时间', () => {
  let m = twoBooks();
  m = linkBooks(m, 'book-weekly', { toBookId: 'book-other' });
  const link = m.books.find((b) => b.id === 'book-weekly').links[0];
  assert.equal(link.createdAt, undefined);
});

test('store：往返保存与坏文件拒绝', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-'));
  try {
    const file = path.join(dir, 'memory.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    saveMemory(file, m);
    assert.deepEqual(loadMemory(file), m);

    fs.writeFileSync(file, '{"schemaVersion":2}', 'utf8');
    assert.throws(() => loadMemory(file), /校验失败/);
    assert.throws(() => saveMemory(file, { schemaVersion: 2 }), /校验不通过/);

    fs.writeFileSync(file, JSON.stringify(m), 'utf8');
    const badRef = structuredClone(m);
    badRef.capsules[0].ref = { nested: new Date(NaN) };
    assert.throws(() => saveMemory(file, badRef), /校验不通过/);
    assert.deepEqual(loadMemory(file), m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
