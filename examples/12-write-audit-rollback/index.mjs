// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 12 · 写入权限与审计回滚：候选 → 写者授权 → 写新版本 → 写审计日志 → 回滚恢复旧版本。
// 输出固定（不打印路径 / 时间 / 随机 id）；临时文件放在 os.tmpdir 并 finally 清理。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyMemory, appendCapsule, validateMemory } from '../../reference/core/memory.mjs';
import { appendCandidate, readCandidates } from '../../reference/authority/candidate.mjs';
import { appendWriteLog, readWriteLog } from '../../reference/authority/write-log.mjs';
import { createAuthority } from '../../reference/authority/authority.mjs';
import { findWriteLogRecord, rollbackMemory } from '../../reference/authority/rollback.mjs';
import { releaseLock, tryAcquireLock } from '../../reference/authority/lock.mjs';

function snapshot(memory, bookIds, capsuleIds) {
  return {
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
    links: [],
  };
}

function logRecord(logId, command, before, after, target) {
  return {
    ts: '2026-01-03T00:00:00.000Z',
    logId,
    sessionId: 'win-main',
    tool: 'book_write',
    command,
    via: 'master',
    target,
    before,
    after,
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-example-12-'));
try {
  const candidateFile = path.join(dir, 'candidate.jsonl');
  const logFile = path.join(dir, 'write-log.jsonl');
  const lockPath = path.join(dir, 'book.lock');

  // 1) 候选：其他窗口只投候选，不写正式书 / 胶囊。
  appendCandidate(
    candidateFile,
    {
      id: 'cand-1',
      sessionId: 'win-other',
      what: '今天把阳台的薄荷搬进屋，放在窗边',
      feel: '看着叶子立起来，心里也松了一点',
      ref: { sessionId: 'win-other', seq: 12 },
      why: '想记住这个让房间亮起来的小动作',
    },
    { now: new Date('2026-01-02T03:04:05.000Z') }
  );
  const candidates = readCandidates(candidateFile);
  console.log(`候选投递：${candidates.entries.length} 条（sessionId=${candidates.entries[0].sessionId}）`);

  // 2) 授权：默认只有写者；应急写权限时 10 分钟，到点自动失效。
  const authority = createAuthority({ writerId: 'win-main' });
  console.log(`非写者写入：${authority.authorize('win-other', { now: 0 }).allowed ? '放行' : '拒绝'}`);
  console.log(`写者写入：${authority.authorize('win-main', { now: 0 }).allowed ? '放行（master）' : '拒绝'}`);
  authority.grantEmergency({
    actorId: 'win-other',
    durationMs: 10 * 60 * 1000,
    now: 0,
    reason: '主窗临时死机',
  });
  const inside = authority.authorize('win-other', { now: 1 });
  console.log(`应急写权（限时内）：${inside.allowed ? `放行（${inside.via}）` : '拒绝'}`);
  const expired = authority.authorize('win-other', { now: 10 * 60 * 1000 });
  console.log(`应急写权（过期）：${expired.allowed ? '放行' : '拒绝'}`);

  // 3) 写者写入新版本，每次成功写入追加一条审计日志（before/after 只存受影响对象）。
  let memory = emptyMemory();
  const beforeCreate = { books: { 'book-mint': null }, capsules: { c1: null }, links: [] };
  memory = appendCapsule(memory, {
    book: { id: 'book-mint', title: '薄荷搬进屋', shelf: '房间/窗边' },
    capsule: { id: 'c1', at: '2026-01-02', what: '薄荷搬进屋，放在窗边', ref: 'win-other#12' },
  });
  appendWriteLog(
    logFile,
    logRecord('wl-1', 'create', beforeCreate, snapshot(memory, ['book-mint'], ['c1']), {
      bookId: 'book-mint',
      capsuleId: 'c1',
    })
  );

  const beforeAppend = snapshot(memory, ['book-mint'], ['c1', 'c2']);
  memory = appendCapsule(memory, {
    book: { id: 'book-mint' },
    capsule: { id: 'c2', at: '2026-01-03', what: '薄荷在窗边晒到太阳，叶子立起来了', ref: 'win-other#12' },
  });
  appendWriteLog(
    logFile,
    logRecord('wl-2', 'append', beforeAppend, snapshot(memory, ['book-mint'], ['c1', 'c2']), {
      bookId: 'book-mint',
      capsuleId: 'c2',
    })
  );
  console.log(`正式写入：新增胶囊 c2，栈顶=${memory.books[0].top}`);
  const entries = readWriteLog(logFile).entries;
  console.log(`写入审计：${entries.length} 条`);

  // 4) 回滚：--last（最近一条 = wl-2 append）删新胶囊并恢复旧顶；再按 logId 回滚 create。
  const lastRecord = findWriteLogRecord(entries, { last: true });
  const restored = rollbackMemory(memory, lastRecord);
  const book = restored.books.find((b) => b.id === 'book-mint');
  console.log(`回滚最近一条：${lastRecord.logId}（${lastRecord.command}）`);
  console.log(`回滚后栈顶：${book.top}，胶囊数：${restored.capsules.length}`);
  console.log(`回滚后校验：${validateMemory(restored).ok ? '通过' : '失败'}`);

  const createRecord = findWriteLogRecord(entries, { logId: 'wl-1' });
  const empty = rollbackMemory(restored, createRecord);
  console.log(`按 logId 回滚 create：书=${empty.books.length}，胶囊=${empty.capsules.length}`);

  // 5) 锁：同一时刻只有一个持有者；持有者释放后才可再获取。
  const lease = tryAcquireLock(lockPath, { owner: 'win-main', ttlMs: 60_000, now: 0 });
  const blocked = tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 60_000, now: 1 });
  const released = releaseLock(lease);
  const again = tryAcquireLock(lockPath, { owner: 'win-other', ttlMs: 60_000, now: 2 });
  console.log(
    `锁：持有中第二个获取${blocked === null ? '失败' : '成功'}；释放后${released && again ? '可再获取' : '不可再获取'}`
  );
  if (again) releaseLock(again);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
