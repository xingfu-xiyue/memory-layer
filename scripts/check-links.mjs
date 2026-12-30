// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// scripts/check-links.mjs
// 检查仓库内 Markdown 的相对链接是否指向真实存在的文件。
// 跳过：代码围栏里的内容、http(s)/mailto 等外链、纯锚点链接。
// 用法：node scripts/check-links.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const LINK_RE = /\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.' || entry.name === '..') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function stripFencedBlocks(text) {
  const lines = text.split(/\r?\n/);
  let inFence = false;
  let fenceMarker = '';
  const out = [];
  for (const line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      if (!inFence) {
        inFence = true;
        fenceMarker = m[1];
      } else if (line.trim().startsWith(fenceMarker)) {
        inFence = false;
      }
      continue;
    }
    if (!inFence) out.push(line);
  }
  return out.join('\n');
}

const files = walk(ROOT);
const errors = [];
let checked = 0;
for (const file of files) {
  const text = stripFencedBlocks(fs.readFileSync(file, 'utf8'));
  const dir = path.dirname(file);
  LINK_RE.lastIndex = 0;
  let m;
  while ((m = LINK_RE.exec(text)) !== null) {
    let target = m[1];
    if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
    if (!target || target.startsWith('#')) continue;
    if (/^(?:https?:|mailto:|tel:|data:)/i.test(target)) continue;
    target = target.split('#')[0].split('?')[0];
    if (!target) continue;
    checked += 1;
    let resolved;
    try {
      resolved = path.resolve(dir, decodeURIComponent(target));
    } catch {
      errors.push(`${path.relative(ROOT, file)} -> ${m[1]}（路径无法解码）`);
      continue;
    }
    if (!fs.existsSync(resolved)) {
      errors.push(`${path.relative(ROOT, file)} -> ${m[1]}`);
    }
  }
}

if (errors.length) {
  console.error(`check-links: ${errors.length} 个相对链接缺失（共检查 ${checked} 个，${files.length} 个 md 文件）`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`check-links: ${checked} 个相对链接全部存在（${files.length} 个 md 文件）`);
