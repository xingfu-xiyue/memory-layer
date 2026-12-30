// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 召回回归集：问题 → 应首先命中哪本书 / 应为空。
// 目标不是跑分，是改数据或改召回规则后，能立刻发现“变差/串味”。
// 用例在 fixtures/recall-cases.json；数据是虚构的（fixtures/recall-memory.json）。

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recall } from './recall.mjs';
import { validateMemory } from '../core/memory.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/recall-memory.json', import.meta.url), 'utf8'));
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/recall-cases.json', import.meta.url), 'utf8'));

test('回归集 fixture 通过 core 校验', () => {
  assert.deepEqual(validateMemory(fixture), { ok: true, errors: [] });
});

test('回归集覆盖：中文改写 / 同义 / 单字 / 中英混合 / 应为空', () => {
  const kinds = new Set(cases.map((c) => c.kind));
  for (const kind of ['中文改写', '同义靠 tags', '单字', '中英混合', '应为空']) {
    assert.ok(kinds.has(kind), `缺少覆盖类型：${kind}`);
  }
});

for (const c of cases) {
  test(`召回回归 [${c.kind}] ${c.query}`, () => {
    const hits = recall(fixture, c.query);
    if (c.expect === null) {
      assert.deepEqual(hits, [], `期望为空，实际命中：${hits.map((h) => h.book.id).join(', ')}`);
    } else {
      assert.equal(
        hits[0]?.book.id,
        c.expect,
        `期望首先命中 ${c.expect}，实际：${hits.map((h) => h.book.id).join(', ') || '无'}`
      );
    }
    if (Array.isArray(c.top3)) {
      assert.deepEqual(hits.slice(0, 3).map((h) => h.book.id), c.top3);
    }
    // 同一输入连跑两次，顺序必须一致
    assert.deepEqual(recall(fixture, c.query).map((h) => h.book.id), hits.map((h) => h.book.id));
  });
}
