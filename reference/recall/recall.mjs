#!/usr/bin/env node
// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/recall/recall.mjs
// 只读栈顶的关键词召回（确定性参考实现）。
// 不搜旧版本、不搜整库、不自动抽取；和 examples/minimal/recall.mjs 同一套打分规则。
// 规则：
// - 查询按空白 / 标点切词，中文再补字符二元组（bigram）；英文按小写比较；
// - 分数 = 命中 token 数 / 查询 token 数，score > 0 即算命中；
// - 排序：score 降序 → 胶囊 at 降序 → book.id 升序 → capsule.id 升序（同分时次序固定）；
// - 空查询返回空数组；
// - maxChars：可选预算，按排序逐条整条装入，装不下就停，绝不截断单条。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEPARATORS = /[\s,，。.？?、;；:：!！]+/u;
const HAN_RUN = /\p{Script=Han}+/gu;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function queryTokens(q) {
  const tokens = new Set();
  const parts = [q, ...q.split(SEPARATORS).filter(Boolean)];
  for (const part of parts) {
    const lowered = part.toLowerCase();
    tokens.add(lowered);
    for (const run of lowered.match(HAN_RUN) ?? []) {
      for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
    }
  }
  return [...tokens];
}

function hayOf(capsule) {
  return [capsule.what, ...(capsule.tags ?? [])].join(' ').toLowerCase();
}

function hitChars(capsule) {
  return [capsule.what ?? '', capsule.feel ?? '', ...(capsule.tags ?? [])]
    .filter(Boolean)
    .join(' ').length;
}

export function recall(memory, query, { topK = 5, maxChars } = {}) {
  const q = String(query ?? '').trim();
  if (!q) return [];
  if (maxChars !== undefined && !(Number.isInteger(maxChars) && maxChars >= 0)) {
    throw new Error('maxChars 必须是非负整数');
  }
  const tokens = queryTokens(q);

  const hits = [];
  for (const book of memory?.books ?? []) {
    const capsule = (memory?.capsules ?? []).find((c) => c.id === book.top);
    if (!capsule || capsule.status !== 'active') continue;
    const hay = hayOf(capsule);
    const score = tokens.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0) / tokens.length;
    // 返回副本：调用者修改命中结果不影响原记忆快照。
    if (score > 0) hits.push({ book: structuredClone(book), capsule: structuredClone(capsule), score });
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      cmp(String(b.capsule.at ?? ''), String(a.capsule.at ?? '')) ||
      cmp(String(a.book.id), String(b.book.id)) ||
      cmp(String(a.capsule.id), String(b.capsule.id))
  );
  const limit = Math.max(0, Number.isInteger(topK) ? topK : 5);
  const limited = hits.slice(0, limit);
  if (maxChars === undefined) return limited;

  const out = [];
  let used = 0;
  for (const hit of limited) {
    const size = hitChars(hit.capsule);
    if (used + size > maxChars) break;
    out.push(hit);
    used += size;
  }
  return out;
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
