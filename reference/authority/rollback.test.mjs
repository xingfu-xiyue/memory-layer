// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, appendCapsule, linkBooks, validateMemory } from '../core/memory.mjs';
import { appendWriteLog, readWriteLog } from './write-log.mjs';
import {
  RollbackError,
  ROLLBACK_COMMANDS,
  findWriteLogRecord,
  rollbackMemory,
} from './rollback.mjs';

const bookA = { id: 'book-a', title: '书 A', shelf: '手/a' };
const bookB = { id: 'book-b', title: '书 B', shelf: '手/b' };
const capA1 = { id: 'a1', at: '2026-01-01', what: 'A 的第一版', ref: 'session-demo#1' };
const capA2 = { id: 'a2', at: '2026-01-02', what: 'A 的第二版', ref: 'session-demo#2' };
const capB1 = { id: 'b1', at: '2026-01-01', what: 'B 的第一版', ref: 'session-demo#3' };

function memoryWithTwoBooks() {
  let m = emptyMemory();
  m = appendCapsule(m, { book: bookA, capsule: capA1 });
  m = appendCapsule(m, { book: bookB, capsule: capB1 });
  return m;
}

const snap = (memory, bookIds = [], capsuleIds = [], links = []) => ({
  books: Object.fromEntries(
    bookIds.map((id) => {
      const book = memory.books.find((b) => b.id === id);
      return [id, book ? structuredClone(book) : null];
    })
  ),
  capsules: Object.fromEntries(
    capsuleIds.map((id) => {
      const cap = memory.capsules.find((c) => c.id === id);
      return [id, cap ? structuredClone(cap) : null];
    })
  ),
  links,
});

const record = (command, before, after = {}) => ({
  ts: '2026-01-02T03:04:05.000Z',
  logId: `wl-${command}`,
  sessionId: 'win-main',
  tool: 'book_write',
  command,
  via: 'master',
  target: {},
  before,
  after,
});

test('create 回滚：删掉新建的书和胶囊，其它书不受影响', () => {
  const base = memoryWithTwoBooks();
  const created = appendCapsule(base, {
    book: { id: 'book-c', title: '书 C', shelf: '手/c' },
    capsule: { id: 'c1', at: '2026-01-03', what: 'C 的第一版', ref: 'session-demo#4' },
  });
  const before = { books: { 'book-c': null }, capsules: { c1: null }, links: [] };
  const after = snap(created, ['book-c'], ['c1']);
  const rec = record('create', before, after);
  assert.equal(ROLLBACK_COMMANDS.includes('create'), true);

  const restored = rollbackMemory(created, rec);
  assert.deepEqual(restored, base);
  assert.deepEqual(validateMemory(restored), { ok: true, errors: [] });
  assert.equal(created.books.length, 3, '传入的 memory 不能被修改');
});

test('append 回滚：删新胶囊、恢复旧顶（active / 未完成）、栈回到旧样', () => {
  const base = memoryWithTwoBooks();
  const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const before = snap(base, ['book-a'], ['a1', 'a2']);
  const after = snap(appended, ['book-a'], ['a1', 'a2']);
  assert.equal(before.capsules.a2, null);
  assert.equal(before.capsules.a1.status, 'active');
  assert.equal(after.capsules.a1.status, 'superseded');
  assert.equal(after.capsules.a2.status, 'active');

  const restored = rollbackMemory(appended, record('append', before, after));
  assert.deepEqual(restored, base);
  assert.equal(restored.books.find((b) => b.id === 'book-a').top, 'a1');
  assert.equal(restored.capsules.some((c) => c.id === 'a2'), false);
  assert.deepEqual(restored.books.find((b) => b.id === 'book-b'), base.books.find((b) => b.id === 'book-b'));
  assert.deepEqual(validateMemory(restored), { ok: true, errors: [] });
  assert.equal(appended.capsules.length, 3, '传入的 memory 不能被修改');
});

test('link 回滚：新链接删除；更新过的链接恢复原值；其它书不动', () => {
  const base = memoryWithTwoBooks();
  const linked = linkBooks(base, 'book-a', { toBookId: 'book-b', kind: 'related', weight: 1, why: '先认识的' });
  const beforeLink = {
    books: { 'book-a': structuredClone(base.books.find((b) => b.id === 'book-a')) },
    capsules: {},
    links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: null }],
  };
  const afterLink = {
    books: { 'book-a': structuredClone(linked.books.find((b) => b.id === 'book-a')) },
    capsules: {},
    links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: structuredClone(linked.books.find((b) => b.id === 'book-a').links[0]) }],
  };
  const restoredFromNewLink = rollbackMemory(linked, record('link', beforeLink, afterLink));
  assert.deepEqual(restoredFromNewLink, base);
  assert.deepEqual(validateMemory(restoredFromNewLink), { ok: true, errors: [] });

  const updated = linkBooks(linked, 'book-a', { toBookId: 'book-b', kind: 'related', weight: 3, why: '后来改了' });
  const oldLink = structuredClone(linked.books.find((b) => b.id === 'book-a').links[0]);
  const beforeUpdate = {
    books: { 'book-a': structuredClone(linked.books.find((b) => b.id === 'book-a')) },
    capsules: {},
    links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: oldLink }],
  };
  const afterUpdate = {
    books: { 'book-a': structuredClone(updated.books.find((b) => b.id === 'book-a')) },
    capsules: {},
    links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: structuredClone(updated.books.find((b) => b.id === 'book-a').links[0]) }],
  };
  const restoredFromUpdate = rollbackMemory(updated, record('link', beforeUpdate, afterUpdate));
  assert.deepEqual(restoredFromUpdate, linked);
  assert.equal(restoredFromUpdate.books.find((b) => b.id === 'book-b').links.length, 0);
  assert.deepEqual(validateMemory(restoredFromUpdate), { ok: true, errors: [] });
});

test('不支持的 command 抛错；坏快照 / 校验失败抛错且不改原 memory', () => {
  const memory = memoryWithTwoBooks();
  assert.throws(
    () => rollbackMemory(memory, record('rollback', { books: {}, capsules: {}, links: [] })),
    (err) => err instanceof RollbackError && err.code === 'UNSUPPORTED_COMMAND'
  );
  assert.throws(
    () => rollbackMemory(memory, record('append', { books: [], capsules: {} })),
    (err) => err instanceof RollbackError && err.code === 'LOG_INVALID'
  );
  assert.throws(
    () =>
      rollbackMemory(
        memory,
        record('append', {
          books: { 'book-a': { ...structuredClone(memory.books[0]), top: 'a2', stack: ['a2', 'a1'] } },
          capsules: { a2: null },
          links: [],
        }, snap(memory, ['book-a'], ['a1', 'a2']))
      ),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_VALIDATION'
  );
  assert.equal(memory.capsules.length, 2);
});

test('findWriteLogRecord：按 logId 与 last 查找；找不到 / 参数错抛 RollbackError', () => {
  const a = record('append', { books: {}, capsules: {}, links: [] });
  a.logId = 'wl-a';
  const b = record('link', { books: {}, capsules: {}, links: [] });
  b.logId = 'wl-b';
  const entries = [a, { logId: 'wl-rollback', command: 'rollback' }, b];

  assert.equal(findWriteLogRecord(entries, { logId: 'wl-a' }), a);
  assert.equal(findWriteLogRecord(entries, { last: true }), b);
  assert.equal(findWriteLogRecord(entries, { logId: 'wl-b' }), b);
  assert.throws(
    () => findWriteLogRecord(entries, { logId: 'wl-none' }),
    (err) => err instanceof RollbackError && err.code === 'LOG_NOT_FOUND'
  );
  assert.throws(
    () => findWriteLogRecord(entries, { logId: 'wl-a', last: true }),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_USAGE'
  );
  assert.throws(
    () => findWriteLogRecord(entries, {}),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_USAGE'
  );
  assert.throws(
    () => findWriteLogRecord([], { last: true }),
    (err) => err instanceof RollbackError && err.code === 'LOG_MISSING'
  );
});

test('rollback：恢复结果不依赖日志对象之后的修改（快照独立）', () => {
  const base = memoryWithTwoBooks();
  const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const before = snap(base, ['book-a'], ['a1', 'a2']);
  const rec = record('append', before, snap(appended, ['book-a'], ['a1', 'a2']));
  const restored = rollbackMemory(appended, rec);
  rec.before.capsules.a1.what = '被篡改';
  rec.before.books['book-a'].title = '被篡改';
  assert.equal(restored.capsules.find((c) => c.id === 'a1').what, capA1.what);
  assert.equal(restored.books.find((b) => b.id === 'book-a').title, bookA.title);
});

test('rollback：日志之后又有新写入时拒绝（ROLLBACK_CONFLICT），不静默丢数据', () => {
  const base = memoryWithTwoBooks();
  const appendedA = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const later = appendCapsule(appendedA, {
    book: { id: 'book-a' },
    capsule: { id: 'a3', at: '2026-01-03', what: 'A 的第三版', ref: 'session-demo#5' },
  });
  const logA = record(
    'append',
    snap(base, ['book-a'], ['a1', 'a2']),
    snap(appendedA, ['book-a'], ['a1', 'a2'])
  );
  assert.throws(
    () => rollbackMemory(later, logA),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_CONFLICT'
  );
});

test('端到端：真实写入→写日志→读回→回滚，三类 command 都回到操作前深拷贝', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-authority-roundtrip-'));
  try {
    const run = (command, afterMem, beforeSnap, afterSnap) => {
      const file = path.join(dir, `${command}.jsonl`);
      appendWriteLog(file, record(command, beforeSnap, afterSnap));
      const entries = readWriteLog(file).entries;
      assert.equal(entries.length, 1);
      return rollbackMemory(afterMem, entries[0]);
    };

    const base = memoryWithTwoBooks();
    const expected = structuredClone(base);
    const created = appendCapsule(base, {
      book: { id: 'book-c', title: '书 C', shelf: '手/c' },
      capsule: { id: 'c1', at: '2026-01-03', what: 'C 的第一版', ref: 'session-demo#4' },
    });
    assert.deepEqual(
      run('create', created, { books: { 'book-c': null }, capsules: { c1: null }, links: [] }, snap(created, ['book-c'], ['c1'])),
      expected
    );

    const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
    assert.deepEqual(
      run('append', appended, snap(base, ['book-a'], ['a1', 'a2']), snap(appended, ['book-a'], ['a1', 'a2'])),
      expected
    );

    const linked = linkBooks(base, 'book-a', { toBookId: 'book-b', kind: 'related', weight: 1, why: '先认识的' });
    const beforeLink = {
      books: { 'book-a': structuredClone(base.books.find((b) => b.id === 'book-a')) },
      capsules: {},
      links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: null }],
    };
    const afterLink = {
      books: { 'book-a': structuredClone(linked.books.find((b) => b.id === 'book-a')) },
      capsules: {},
      links: [{ fromBookId: 'book-a', toBookId: 'book-b', link: structuredClone(linked.books.find((b) => b.id === 'book-a').links[0]) }],
    };
    assert.deepEqual(run('link', linked, beforeLink, afterLink), expected);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rollback：较早日志之后新增的别的书保留（不因回滚旧日志而丢）', () => {
  const base = memoryWithTwoBooks();
  const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const withNewBook = appendCapsule(appended, {
    book: { id: 'book-c', title: '书 C', shelf: '手/c' },
    capsule: { id: 'c1', at: '2026-01-03', what: 'C 的第一版', ref: 'session-demo#4' },
  });
  const logA = record(
    'append',
    snap(base, ['book-a'], ['a1', 'a2']),
    snap(appended, ['book-a'], ['a1', 'a2'])
  );
  const restored = rollbackMemory(withNewBook, logA);
  const expected = appendCapsule(base, {
    book: { id: 'book-c', title: '书 C', shelf: '手/c' },
    capsule: { id: 'c1', at: '2026-01-03', what: 'C 的第一版', ref: 'session-demo#4' },
  });
  assert.deepEqual(restored, expected);
});

test('rollback：较早日志之后目标书被 linkBooks 改过时拒绝（ROLLBACK_CONFLICT）', () => {
  const base = memoryWithTwoBooks();
  const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const linked = linkBooks(appended, 'book-a', { toBookId: 'book-b', kind: 'related', weight: 1, why: '后加的' });
  const logA = record(
    'append',
    snap(base, ['book-a'], ['a1', 'a2']),
    snap(appended, ['book-a'], ['a1', 'a2'])
  );
  assert.throws(
    () => rollbackMemory(linked, logA),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_CONFLICT'
  );
});

test('rollback：after 为空快照时拒绝（无法确认当前状态）', () => {
  const base = memoryWithTwoBooks();
  assert.throws(
    () => rollbackMemory(base, record('append', { books: {}, capsules: {}, links: [] }, {})),
    (err) => err instanceof RollbackError && err.code === 'LOG_INVALID'
  );
});

test('rollback：create 后出现指向被删书的链接时拒绝（校验失败，不静默悬空）', () => {
  const base = memoryWithTwoBooks();
  const created = appendCapsule(base, {
    book: { id: 'book-c', title: '书 C', shelf: '手/c' },
    capsule: { id: 'c1', at: '2026-01-03', what: 'C 的第一版', ref: 'session-demo#4' },
  });
  const linked = linkBooks(created, 'book-a', { toBookId: 'book-c', kind: 'related', weight: 1, why: '后加的链接' });
  const logCreate = record(
    'create',
    { books: { 'book-c': null }, capsules: { c1: null }, links: [] },
    snap(created, ['book-c'], ['c1'])
  );
  assert.throws(
    () => rollbackMemory(linked, logCreate),
    (err) => err instanceof RollbackError && err.code === 'ROLLBACK_VALIDATION'
  );
});

test('rollback：before 里会被恢复的书在 after 缺对应项时拒绝（无法确认当前状态）', () => {
  const base = memoryWithTwoBooks();
  const appended = appendCapsule(base, { book: { id: 'book-a' }, capsule: capA2 });
  const before = snap(base, ['book-a'], ['a1', 'a2']);
  const after = snap(appended, ['book-a'], ['a1', 'a2']);
  delete after.books['book-a'];
  assert.throws(
    () => rollbackMemory(appended, record('append', before, after)),
    (err) => err instanceof RollbackError && err.code === 'LOG_INVALID'
  );
});
