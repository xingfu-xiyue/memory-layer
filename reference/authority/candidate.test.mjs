// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CANDIDATE_VERSION,
  appendCandidate,
  readCandidates,
  validateCandidate,
} from './candidate.mjs';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-authority-candidate-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('appendCandidate：写一行 JSONL，字段齐全且不写正式记忆', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'candidate.jsonl');
    const record = appendCandidate(
      file,
      {
        id: 'cand-1',
        sessionId: 'win-other',
        what: '今天把阳台的薄荷搬进屋',
        feel: '踏实了一点',
        ref: { sessionId: 'win-other', seq: 12 },
        why: '想固定这个小习惯',
      },
      { now: new Date('2026-01-02T03:04:05.000Z') }
    );
    assert.equal(record.v, CANDIDATE_VERSION);
    assert.equal(record.id, 'cand-1');
    assert.equal(record.at, '2026-01-02T03:04:05.000Z');
    assert.deepEqual(record.ref, { sessionId: 'win-other', seq: 12 });
    assert.equal(record.why, '想固定这个小习惯');

    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    assert.deepEqual(JSON.parse(lines[0]), record);
    assert.ok(!fs.existsSync(path.join(dir, 'memory.json')), '不应生成正式记忆文件');
  });
});

test('appendCandidate：at 缺省用 now，ref / why 缺省为 null', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'candidate.jsonl');
    const record = appendCandidate(
      file,
      { sessionId: 'win-other', what: '发生了什么', feel: '感受' },
      { now: new Date('2026-02-03T00:00:00.000Z') }
    );
    assert.match(record.id, /^cand-[0-9a-f]+$/);
    assert.equal(record.at, '2026-02-03T00:00:00.000Z');
    assert.equal(record.ref, null);
    assert.equal(record.why, null);
    assert.deepEqual(readCandidates(file).entries, [record]);
  });
});

test('appendCandidate：缺必填 / 非法 ref 直接抛错，不落盘', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'candidate.jsonl');
    for (const missing of ['sessionId', 'what', 'feel']) {
      const input = { sessionId: 'win-other', what: '发生了什么', feel: '感受', id: 'cand-x' };
      delete input[missing];
      assert.throws(() => appendCandidate(file, input), new RegExp(missing));
    }
    assert.throws(
      () => appendCandidate(file, { sessionId: 'w', what: 'x', feel: 'y', id: 'cand-x', ref: 42 }),
      /ref/
    );
    assert.equal(fs.existsSync(file), false);
  });
});

test('appendCandidate：id 重复抛错，不改已有行', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'candidate.jsonl');
    const input = { id: 'cand-1', sessionId: 'w', what: '第一件', feel: '好' };
    appendCandidate(file, input);
    assert.throws(
      () => appendCandidate(file, { ...input, what: '第二件' }),
      /id 重复/
    );
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
    assert.equal(readCandidates(file).entries[0].what, '第一件');
  });
});

test('readCandidates：文件不存在返回空；坏行不静默，计入 badCount', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'candidate.jsonl');
    assert.deepEqual(readCandidates(file), {
      exists: false,
      file: path.resolve(file),
      entries: [],
      badLines: [],
      badCount: 0,
      duplicateIds: [],
    });

    appendCandidate(file, { id: 'cand-1', sessionId: 'w', what: '好的一条', feel: '平静' });
    fs.appendFileSync(file, '{坏 JSON\n');
    fs.appendFileSync(file, `${JSON.stringify({ id: 'cand-2', sessionId: 'w', what: '缺 feel' })}\n`);
    const read = readCandidates(file);
    assert.equal(read.entries.length, 1);
    assert.equal(read.badCount, 2);
    assert.deepEqual(read.badLines.map((b) => b.line), [2, 3]);
    assert.equal(validateCandidate({ id: 'x' }).ok, false);
  });
});
