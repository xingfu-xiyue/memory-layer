// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, validateMemory, appendCapsule, linkBooks, getTopCapsule, proximityForShelf } from './memory.mjs';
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

test('store：BOM 与 CRLF 可读，读回内容与写入一致', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-bom-'));
  try {
    const file = path.join(dir, 'memory.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    const crlf = JSON.stringify(m, null, 2).replace(/\n/g, '\r\n') + '\r\n';
    fs.writeFileSync(file, '\uFEFF' + crlf, 'utf8');
    assert.deepEqual(loadMemory(file), m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store：缺少 schemaVersion 按旧版 v1 读取（只在内存补，不改原文件）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-legacy-'));
  try {
    const file = path.join(dir, 'memory.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    const legacy = structuredClone(m);
    delete legacy.schemaVersion;
    fs.writeFileSync(file, JSON.stringify(legacy, null, 2), 'utf8');
    const loaded = loadMemory(file);
    assert.equal(loaded.schemaVersion, 1);
    assert.deepEqual(validateMemory(loaded), { ok: true, errors: [] });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).schemaVersion, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store：版本高于支持值时拒绝读和写，提示迁移且不覆盖原文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-ver-'));
  try {
    const file = path.join(dir, 'memory.json');
    const future = JSON.stringify({ schemaVersion: 99, books: [], capsules: [] }) + '\n';
    fs.writeFileSync(file, future, 'utf8');
    assert.throws(() => loadMemory(file), /schemaVersion=99 高于本实现支持的最高版本 1.*§8/);
    assert.throws(
      () => saveMemory(file, emptyMemory()),
      /现有文件校验不通过.*schemaVersion=99 高于本实现.*为避免覆盖旧数据/
    );
    assert.equal(fs.readFileSync(file, 'utf8'), future);
    const fresh = path.join(dir, 'new.json');
    assert.throws(() => saveMemory(fresh, { schemaVersion: 99, books: [], capsules: [] }), /校验不通过.*高于本实现.*§8/);
    assert.equal(fs.existsSync(fresh), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store：坏 JSON 报错带文件、规则和修法；不覆盖损坏文件，也不影响别的文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-bad-'));
  try {
    const bad = path.join(dir, 'bad.json');
    const good = path.join(dir, 'good.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    const broken = '{ "schemaVersion": 1, "books": [ { "what": "SECRET_LEAK_MARKER" ';
    fs.writeFileSync(bad, broken, 'utf8');
    saveMemory(good, m);

    assert.throws(() => loadMemory(bad), (err) => {
      assert.match(err.message, /bad\.json/);
      assert.match(err.message, /JSON 解析错误/);
      assert.match(err.message, /docs\/08-数据结构\.md/);
      assert.doesNotMatch(err.message, /SECRET_LEAK_MARKER/);
      return true;
    });
    assert.equal(fs.readFileSync(bad, 'utf8'), broken);
    assert.throws(
      () => saveMemory(bad, m),
      /现有文件不是合法 JSON.*为避免覆盖损坏文件.*先备份并修复或移走/
    );
    assert.throws(
      () => saveMemory(bad, m, { validate: false }),
      /现有文件不是合法 JSON.*为避免覆盖损坏文件/
    );
    assert.equal(fs.readFileSync(bad, 'utf8'), broken);
    assert.deepEqual(loadMemory(good), m);
    saveMemory(good, appendCapsule(m, { book: { id: 'book-weekly' }, capsule: c2 }));
    assert.equal(loadMemory(good).capsules.length, 2);
    const empty = path.join(dir, 'empty.json');
    fs.writeFileSync(empty, '', 'utf8');
    saveMemory(empty, m);
    assert.deepEqual(loadMemory(empty), m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store：validate:false 也不允许把无法 JSON 化的值写成损坏文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-json-'));
  try {
    for (const [name, value] of [
      ['undefined', undefined],
      ['function', () => {}],
      ['symbol', Symbol('x')],
      ['toJSON-undefined', { toJSON() { return undefined; } }],
      ['bigint', 1n],
      ['circular', (() => { const a = {}; a.self = a; return a; })()],
    ]) {
      const file = path.join(dir, `${name}.json`);
      assert.throws(() => saveMemory(file, value, { validate: false }), /无法序列化为 JSON/);
      assert.equal(fs.existsSync(file), false);
    }
    const defaultFile = path.join(dir, 'default.json');
    assert.throws(() => saveMemory(defaultFile, undefined), /校验不通过/);
    assert.equal(fs.existsSync(defaultFile), false);
    const existing = path.join(dir, 'existing.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    saveMemory(existing, m);
    assert.throws(() => saveMemory(existing, undefined, { validate: false }), /无法序列化为 JSON/);
    assert.throws(() => saveMemory(existing, 1n, { validate: false }), /无法序列化为 JSON/);
    assert.deepEqual(loadMemory(existing), m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateMemory：重复 id 与路径穿越写法被拒绝', () => {
  const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  const dupBook = structuredClone(m);
  dupBook.books.push(structuredClone(dupBook.books[0]));
  assert.ok(validateMemory(dupBook).errors.some((e) => e.includes('id 重复')));
  const dupCap = structuredClone(m);
  dupCap.capsules.push(structuredClone(dupCap.capsules[0]));
  assert.ok(validateMemory(dupCap).errors.some((e) => e.includes('id 重复')));

  assert.throws(
    () => appendCapsule(emptyMemory(), {
      book: { ...bookWeekly, id: '../escape/book' },
      capsule: c1,
    }),
    /路径分隔符|路径穿越/
  );
  assert.throws(
    () => appendCapsule(emptyMemory(), {
      book: bookWeekly,
      capsule: { ...c1, id: '..' },
    }),
    /不能是 "\." 或 "\.\."/
  );
  const slashCap = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  slashCap.capsules[0].id = 'cap/../x';
  slashCap.books[0].stack = ['cap/../x'];
  slashCap.books[0].top = 'cap/../x';
  assert.ok(validateMemory(slashCap).errors.some((e) => e.includes('路径分隔符')));
});

test('shelf：区继承 proximity，新加区默认 3；没有区/架/书时新书自动建', () => {
  assert.equal(proximityForShelf('心/us/pact'), 1);
  assert.equal(proximityForShelf('手/craft'), 2);
  assert.equal(proximityForShelf('房间/日常'), 3);
  assert.equal(proximityForShelf('屋外/世界'), 4);
  assert.equal(proximityForShelf('新区域/新架'), 3);
  assert.equal(proximityForShelf('constructor/x'), 3);

  const inHeart = appendCapsule(emptyMemory(), {
    book: { id: 'book-heart', title: '心的新书', shelf: '心/约定' },
    capsule: { id: 'c1', at: '2026-01-02', what: '一件小事', ref: 'session-demo#1' },
  });
  assert.equal(inHeart.books[0].proximity, 1);

  const inNewZone = appendCapsule(emptyMemory(), {
    book: { id: 'book-zone', title: '新区的新书', shelf: '新区域/新架' },
    capsule: { id: 'c1', at: '2026-01-02', what: '一件小事', ref: 'session-demo#1' },
  });
  assert.equal(inNewZone.books[0].proximity, 3);
  assert.equal(inNewZone.books[0].top, 'c1');

  const single = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
  single.books[0].shelf = '没斜杠';
  assert.ok(validateMemory(single).errors.some((e) => e.includes('区/架')));
  for (const badShelf of ['手//x', '手/a/', '手/ ', '手/ /x', '/手']) {
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    m.books[0].shelf = badShelf;
    assert.ok(
      validateMemory(m).errors.some((e) => e.includes('区/架')),
      `应拒绝空段 shelf：${JSON.stringify(badShelf)}`
    );
  }
});

test('shelf：旧数据没有 / 时加载失败并提示补成「区/架」', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-shelf-'));
  try {
    const file = path.join(dir, 'memory.json');
    const m = appendCapsule(emptyMemory(), { book: bookWeekly, capsule: c1 });
    m.books[0].shelf = '书架A';
    fs.writeFileSync(file, JSON.stringify(m), 'utf8');
    assert.throws(() => loadMemory(file), /区\/架/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
