// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 跑 examples/ 下每个编号示例，并把标准输出与 README 的「预期输出」逐字比对。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const dirs = fs.readdirSync(here, { withFileTypes: true })
  .filter((ent) => ent.isDirectory() && /^\d{2}-/.test(ent.name))
  .map((ent) => ent.name)
  .sort();

function expectedOutput(readmePath) {
  const readme = fs.readFileSync(readmePath, 'utf8');
  const marker = '## 预期输出';
  const start = readme.indexOf(marker);
  assert.ok(start >= 0, `${readmePath} 缺少「## 预期输出」`);
  // 只取「## 预期输出」这一小节，别把后面「## 对应测试」里的代码块误当预期输出。
  const section = readme.slice(start + marker.length).split(/^## /m)[0];
  const blocks = [...section.matchAll(/```(?:text|txt)\r?\n([\s\S]*?)```/g)];
  assert.equal(blocks.length, 1, `${readmePath} 的「## 预期输出」小节必须恰好有一个 text 代码块`);
  return blocks[0][1].replace(/\r\n/g, '\n').trimEnd();
}

assert.ok(dirs.length > 0, 'examples/ 里没有编号示例目录');

for (const dir of dirs) {
  test(`示例 ${dir}：可运行，且输出与 README 预期一致`, () => {
    const exampleDir = path.join(here, dir);
    const readmePath = path.join(exampleDir, 'README.md');
    const entry = path.join(exampleDir, 'index.mjs');
    assert.ok(fs.existsSync(readmePath), `${dir} 缺少 README.md`);
    assert.ok(fs.existsSync(entry), `${dir} 缺少 index.mjs`);

    const expected = expectedOutput(readmePath);
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const run = spawnSync(process.execPath, ['index.mjs'], {
      cwd: exampleDir,
      encoding: 'utf8',
      timeout: 60_000,
      env,
    });
    assert.equal(run.error, undefined, `${dir} 启动失败：${run.error?.message}`);
    assert.equal(run.status, 0, `${dir} 退出码 ${run.status}：${run.stderr}`);
    assert.equal(String(run.stderr).trim(), '', `${dir} 有 stderr 输出：${run.stderr}`);
    const actual = String(run.stdout).replace(/\r\n/g, '\n').trimEnd();
    assert.equal(actual, expected, `${dir} 的标准输出与 README「预期输出」不一致`);
  });
}

test('examples/README.md 的示例清单与目录一致（防增删后索引漂移）', () => {
  const readme = fs.readFileSync(path.join(here, 'README.md'), 'utf8');
  const listed = new Set([...readme.matchAll(/`(\d{2}-[a-z-]+)`/g)].map((m) => m[1]));
  assert.deepEqual([...listed].sort(), [...dirs]);
});
