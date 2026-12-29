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

const tokens = [...new Set([query, ...query.split(/[\s,，。？?]+/).filter(Boolean)])];

function score(text) {
  return tokens.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0) / tokens.length;
}

const hits = [];
for (const book of data.books) {
  const top = data.capsules.find((c) => c.id === book.top);
  if (!top) continue;
  const hay = [top.what, ...(top.tags || [])].join(' ');
  const s = score(hay);
  if (s > 0) hits.push({ book, capsule: top, score: s });
}

hits.sort((a, b) => b.score - a.score || String(b.capsule.at).localeCompare(String(a.capsule.at)));

for (const h of hits) {
  console.log(`命中：${h.book.title}（${h.book.id}）`);
  console.log(`栈顶：${h.capsule.id}｜${h.capsule.what}｜${h.capsule.at}`);
}

if (!hits.length) console.log('没有命中');
