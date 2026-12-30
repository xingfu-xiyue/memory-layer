#!/usr/bin/env node
// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 最小召回示例：读 memory.json，只在「书栈顶」里按关键词命中排序。
// 用法：node recall.mjs 周报
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(HERE, 'memory.json'), 'utf8'));
const query = process.argv.slice(2).join(' ').trim();

if (!query) {
  console.log('用法: node recall.mjs <问题关键词>');
  process.exit(1);
}

const SEPARATORS = /[\s,，。.？?、;；:：!！]+/u;
const HAN_RUN = /\p{Script=Han}+/gu;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// 与 reference/recall 同一套打分规则：按空白/标点切词，中文补字符二元组，英文转小写。
const tokens = (() => {
  const set = new Set();
  const parts = [query, ...query.split(SEPARATORS).filter(Boolean)];
  for (const part of parts) {
    const lowered = part.toLowerCase();
    set.add(lowered);
    for (const run of lowered.match(HAN_RUN) ?? []) {
      for (let i = 0; i + 1 < run.length; i += 1) set.add(run.slice(i, i + 2));
    }
  }
  return [...set];
})();

function score(text) {
  return tokens.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0) / tokens.length;
}

const hits = [];
for (const book of data.books) {
  const top = data.capsules.find((c) => c.id === book.top);
  if (!top) continue;
  const hay = [top.what, ...(top.tags || [])].join(' ').toLowerCase();
  const s = score(hay);
  if (s > 0) hits.push({ book, capsule: top, score: s });
}

hits.sort(
  (a, b) =>
    b.score - a.score ||
    cmp(String(b.capsule.at ?? ''), String(a.capsule.at ?? '')) ||
    cmp(String(a.book.id), String(b.book.id)) ||
    cmp(String(a.capsule.id), String(b.capsule.id))
);

for (const h of hits) {
  console.log(`命中：${h.book.title}（${h.book.id}）`);
  console.log(`栈顶：${h.capsule.id}｜${h.capsule.what}｜${h.capsule.at}`);
}

if (!hits.length) console.log('没有命中');
