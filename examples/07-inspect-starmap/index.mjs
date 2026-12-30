// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 07 · 星图诊断：只读一份自带的示例状态，生成离线星图 HTML，并确认只读诊断视图在里面。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-example-07-'));
try {
  // 自带 fixture：不读仓库里的示例数据，也不读你的真实记忆；换掉仓库样例不会影响这个示例。
  const stateDir = path.join(dir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'data.json'), JSON.stringify({
    schemaVersion: 1,
    books: [
      { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft', top: 'c2', stack: ['c2', 'c1'], proximity: 2, status: 'active', links: [] },
      { id: 'book-trip', title: '周末安排', shelf: '房间/日常', top: 'c3', stack: ['c3'], proximity: 3, status: 'active', links: [{ toBookId: 'book-weekly', kind: 'related', weight: 1, why: '示例链接' }] },
    ],
    capsules: [
      { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', feel: '', status: 'superseded', nodeState: '已完成', ref: 'session-demo#12', bookId: 'book-weekly', tags: ['周报', '周五'], importance: 0.6 },
      { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', feel: '', status: 'active', nodeState: '未完成', ref: 'session-demo#18', bookId: 'book-weekly', tags: ['周报', '周四'], importance: 0.8 },
      { id: 'c3', at: '2026-01-10', what: '周末去公园', feel: '', status: 'active', nodeState: '未完成', ref: 'session-demo#20', bookId: 'book-trip', tags: ['周末'], importance: 0.5 },
    ],
  }, null, 2));
  const outFile = path.join(dir, 'starmap.html');
  const stdout = execFileSync(process.execPath, [path.join(repoRoot, 'starmap', 'build.mjs')], {
    env: { ...process.env, STARMAP_STATE: stateDir, STARMAP_OUT: outFile },
    encoding: 'utf8',
  });
  const countsLine = stdout.split('\n').find((line) => line.startsWith('counts '));
  if (!countsLine) throw new Error('星图构建没有输出 counts');
  const counts = JSON.parse(countsLine.slice('counts '.length));
  const html = fs.readFileSync(outFile, 'utf8');
  console.log(`星图生成：${fs.existsSync(outFile) ? '成功' : '失败'}`);
  console.log(`counts：书 ${counts.books}｜胶囊 ${counts.capsules}｜链接 ${counts.links}｜区域 ${counts.regions}`);
  console.log(`只读诊断视图：${html.includes('诊断') ? '有' : '无'}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
