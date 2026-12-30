// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 星图构建的最小自动化检查：用虚构示例数据生成到临时目录，确认数据字段与诊断视图入口都在。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

test('build 能生成星图，输出诊断所需字段与只读诊断入口', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-build-'));
  const out = path.join(dir, 'starmap.html');
  try {
    execFileSync(process.execPath, ['build.mjs'], {
      cwd: HERE,
      env: { ...process.env, STARMAP_OUT: out },
      encoding: 'utf8',
    });
    const html = fs.readFileSync(out, 'utf8');
    assert.ok(html.includes('诊断视图：被取代 / 从未召回 / 快忘了'), '缺少诊断视图入口');
    const line = html.split('\n').find((l) => l.startsWith('const DATA = '));
    assert.ok(line, '页内没有找到 DATA 数据行');
    const data = JSON.parse(line.slice('const DATA = '.length).replace(/;\s*$/, ''));
    assert.equal(data.counts.books, 5);
    assert.equal(data.counts.capsules, 7);
    const b2 = data.books.find((b) => b.id === 'book-example-2');
    assert.equal(b2.c, 2, 'book-example-2 应能看出有旧版本');
    assert.equal(typeof b2.lt, 'string', '应带上最近触及时间供诊断显示');
    assert.ok(data.books.some((b) => b.u === 0), '示例数据应有从未被召回的书');
    assert.ok(data.books.some((b) => b.w < 0.15) === false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('数据里没有写死真实旧馆条数（模板保持通用）', () => {
  const tpl = fs.readFileSync(path.join(ROOT, 'starmap', 'template.html'), 'utf8');
  assert.ok(!tpl.includes('旧馆 2053'), '模板不应写死真实数据条数');
});
