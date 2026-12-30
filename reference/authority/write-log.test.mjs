// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendWriteLog, readWriteLog, validateWriteLogRecord, WRITE_LOG_VIA } from './write-log.mjs';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-authority-writelog-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const baseRecord = (over = {}) => ({
  ts: '2026-01-02T03:04:05.000Z',
  logId: 'wl-1',
  sessionId: 'win-main',
  tool: 'book_write',
  command: 'append',
  via: 'master',
  target: { bookId: 'book-a', capsuleId: 'c2' },
  before: { books: {}, capsules: {} },
  after: { books: {}, capsules: {} },
  ...over,
});

test('appendWriteLog：一行一条，字段按 docs §3，读回保持顺序', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'write-log.jsonl');
    const first = baseRecord();
    const second = baseRecord({ logId: 'wl-2', command: 'create', via: 'emergency' });
    appendWriteLog(file, first);
    appendWriteLog(file, second);

    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);
    for (const key of ['ts', 'logId', 'sessionId', 'tool', 'command', 'via', 'target', 'before', 'after']) {
      assert.ok(key in JSON.parse(lines[0]), `缺字段 ${key}`);
    }
    const read = readWriteLog(file);
    assert.equal(read.exists, true);
    assert.deepEqual(read.entries, [first, second]);
    assert.equal(read.badCount, 0);
  });
});

test('write-log：落盘的是快照，之后修改入参不影响已写入的 before / after', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'log.jsonl');
    const record = baseRecord({
      logId: 'wl-snap',
      before: { books: { 'book-a': { id: 'book-a', title: '旧标题' } }, capsules: {} },
      after: { books: { 'book-a': { id: 'book-a', title: '新标题' } }, capsules: {} },
    });
    appendWriteLog(file, record);
    record.before.books['book-a'].title = '被改了';
    record.after.books['book-a'].title = '也被改了';
    const { entries } = readWriteLog(file);
    assert.equal(entries[0].before.books['book-a'].title, '旧标题');
    assert.equal(entries[0].after.books['book-a'].title, '新标题');
  });
});

test('validateWriteLogRecord：缺字段 / 非法 via / 非对象快照都判不通过', () => {
  assert.deepEqual(validateWriteLogRecord(baseRecord()), { ok: true, errors: [] });
  for (const key of ['ts', 'logId', 'sessionId', 'tool', 'command', 'via', 'target', 'before', 'after']) {
    const bad = baseRecord();
    delete bad[key];
    assert.equal(validateWriteLogRecord(bad).ok, false, `缺 ${key} 应不通过`);
  }
  assert.equal(validateWriteLogRecord(baseRecord({ via: 'other' })).ok, false);
  assert.equal(validateWriteLogRecord(baseRecord({ ts: 'not-a-date' })).ok, false);
  assert.equal(validateWriteLogRecord(baseRecord({ before: [] })).ok, false);
  assert.deepEqual(WRITE_LOG_VIA, ['master', 'emergency']);
});

test('appendWriteLog：校验不通过不入文件；logId 重复拒绝追加', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'write-log.jsonl');
    assert.throws(() => appendWriteLog(file, baseRecord({ via: 'other' })), /校验不通过/);
    assert.equal(fs.existsSync(file), false);

    appendWriteLog(file, baseRecord());
    assert.throws(
      () => appendWriteLog(file, baseRecord({ command: 'link' })),
      /logId 重复/
    );
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
  });
});

test('readWriteLog：文件不存在返回空；坏行与重复 logId 都被报告', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'write-log.jsonl');
    const empty = readWriteLog(file);
    assert.equal(empty.exists, false);
    assert.deepEqual(empty.entries, []);

    fs.writeFileSync(
      file,
      [
        JSON.stringify(baseRecord()),
        '{坏 JSON',
        JSON.stringify(baseRecord({ ts: 'bad-time' })),
        JSON.stringify(baseRecord()),
        '',
      ].join('\n'),
      'utf8'
    );
    const read = readWriteLog(file);
    assert.equal(read.entries.length, 2);
    assert.equal(read.badCount, 2);
    assert.deepEqual(read.badLines.map((b) => b.line), [2, 3]);
    assert.deepEqual(read.duplicateIds, ['wl-1']);
  });
});
