// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 09 · 旧馆兜底：新旧同查时新条在前、旧条在后；旧条保守去重并限上限；旧馆加载失败不影响新条。
import {
  OLD_LIBRARY_NOTE,
  mergeOldLibrary,
  recallWithOldFallback,
} from '../../reference/index/old-library.mjs';

const newItems = ['周报改成周四发送', '晚上十点前睡', '客厅的灯换成暖光'];
const oldItems = [
  '周报改成周四发送', // 精确重复 → 丢旧
  '周报改成周四', // 旧条较短且是新条前缀 → 丢旧
  '周报改成周四发送，记得抄送老板', // 新条是旧条前缀（旧条更长）→ 留
  '客厅的灯换成暖光', // 精确重复 → 丢旧
  '晚上十点前睡吧', // 新条是旧条前缀（旧条更长）→ 留
  '周报改成周五发送', // 相似但不是前缀 → 留
  '旧馆的第三条', // 超过上限 2 → 截掉
];

const merged = mergeOldLibrary({ newItems, oldItems });
console.log(`新条：${newItems.length} 条`);
console.log(
  `旧条：${oldItems.length} 条 → 去重丢弃 ${merged.dropped.duplicate} 条、上限截掉 ${merged.dropped.truncated} 条、保留 ${merged.keptOld.length} 条`
);
console.log(`旧条前提示：${merged.text.includes(OLD_LIBRARY_NOTE) ? '有' : '无'}`);
console.log('合并文本（新在前、旧在后）：');
console.log(merged.text);

const zero = mergeOldLibrary({ newItems, oldItems, maxOldItems: 0 });
console.log(`上限 0：附旧条 ${zero.keptOld.length} 条，只留新条：${zero.text === newItems.join('\n') ? '是' : '否'}`);

let calls = 0;
const off = await recallWithOldFallback({
  newItems: ['新条'],
  oldFallback: false,
  loadOld: () => {
    calls += 1;
    return ['旧馆甲'];
  },
});
console.log(`oldFallback=false：调用旧馆加载器 ${calls} 次，只留新条 ${off.items.length} 条`);

const failed = await recallWithOldFallback({
  newItems: ['周报改成周四发送'],
  loadOld: () => {
    throw new Error('旧馆文件损坏');
  },
});
console.log(`旧馆加载失败：新条 ${failed.items.length} 条，旧条 ${failed.keptOld.length} 条，failure=${failed.failure.message}`);

const timeout = await recallWithOldFallback({
  newItems: ['周报改成周四发送'],
  loadOld: () => new Promise(() => {}),
  timeoutMs: 20,
});
console.log(`旧馆加载超时：新条 ${timeout.items.length} 条，failure=${timeout.failure.kind}`);
