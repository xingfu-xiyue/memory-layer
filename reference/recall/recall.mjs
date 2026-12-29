#!/usr/bin/env node
// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/recall/recall.mjs
// 只读栈顶的关键词召回（确定性参考实现）。
// 不搜旧版本、不搜整库、不自动抽取；和 examples/minimal/recall.mjs 同一套打分规则。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function recall(memory, query, { topK = 5 } = {}) {
  const q = String(query ?? '').trim();
  if (!q) throw new Error('query 不能为空');
  const tokens = [...new Set([q, ...q.split(/[\s,，。？?]+/).filter(Boolean)])];

  const hits = [];
  for (const book of memory?.books ?? []) {
    const capsule = (memory?.capsules ?? []).find((c) => c.id === book.top);
    if (!capsule || capsule.status !== 'active') continue;
    const hay = [capsule.what, ...(capsule.tags ?? [])].join(' ');
    const score = tokens.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0) / tokens.length;
    // 返回副本：调用者修改命中结果不影响原记忆快照。
    if (score > 0) hits.push({ book: structuredClone(book), capsule: structuredClone(capsule), score });
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      String(b.capsule.at ?? '').localeCompare(String(a.capsule.at ?? ''))
  );
  const limit = Math.max(0, Number.isInteger(topK) ? topK : 5);
  return hits.slice(0, limit);
}

function main() {
  const args = process.argv.slice(2);
  let file = null;
  const words = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file') {
      file = args[++i] ?? null;
    } else {
      words.push(args[i]);
    }
  }
  const query = words.join(' ').trim();
  if (!query) {
    console.error('用法: node recall.mjs [--file memory.json] <问题关键词>');
    process.exit(1);
  }

  const here = path.dirname(fileURLToPath(import.meta.url));
  const dataPath = file ? path.resolve(file) : path.resolve(here, '../../examples/minimal/memory.json');
  const memory = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  const hits = recall(memory, query);
  for (const hit of hits) {
    console.log(`命中：${hit.book.title}（${hit.book.id}）`);
    console.log(`栈顶：${hit.capsule.id}｜${hit.capsule.what}｜${hit.capsule.at}`);
  }
  if (!hits.length) console.log('没有命中');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
