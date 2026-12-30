// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 11 · 永久记忆：固定区上限、被提起 +1 后排序、永不自动降层/删除、显式删除。
import {
  createPermanentMemory,
  add,
  touch,
  remove,
  list,
} from '../../reference/index/permanent.mjs';

let store = createPermanentMemory({ cap: 3 });
store = add(store, { id: 'p1', title: '旧事', what: '很久以前定下的事', at: '2025-12-01T00:00:00.000Z' });
store = add(store, { id: 'p2', title: '日常', what: '每天都会想起的事', at: '2026-01-02T00:00:00.000Z' });
store = add(store, { id: 'p3', title: '约定', what: '说好不丢的约定', at: '2026-01-03T00:00:00.000Z' });

console.log(`固定区上限：${store.cap}`);
console.log(`写入 p1 / p2 / p3：${list(store).length} 条`);

let rejected = false;
try {
  store = add(store, { id: 'p4', title: '多余', what: '超限的一条', at: '2026-01-04T00:00:00.000Z' });
} catch {
  rejected = true;
}
console.log(`再写 p4：${rejected ? '拒绝（固定区已满，不压缩、不淘汰）' : '未拒绝'}`);

store = touch(store, 'p1', '2026-01-04T00:00:00.000Z');
store = touch(store, 'p3', '2026-01-05T00:00:00.000Z');
store = touch(store, 'p3', '2026-01-06T00:00:00.000Z');

const rows = list(store);
console.log(`排序（次数多在前）：${rows.map((r) => `${r.id}(${r.useCount})`).join(' > ')}`);
console.log(`全部仍在最热层：${rows.every((r) => r.layer === 'hottest') ? '是' : '否'}`);

store = remove(store, 'p2');
console.log(`显式删除 p2 后：${list(store).map((r) => r.id).join(' > ')}，剩 ${list(store).length} 条`);
