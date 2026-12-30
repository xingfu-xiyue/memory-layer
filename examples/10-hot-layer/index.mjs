// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 10 · 热层与衰减：固定时刻下，useCount 和时间决定落在哪一层；touch 后被呼应回到最热层。
import {
  LAYER,
  LAYER_LABELS,
  buildHotLayer,
  searchRecords,
  recordsInLayer,
  touch,
} from '../../reference/index/hot-layer.mjs';

const now = '2026-01-10T00:00:00.000Z';
const day = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(Date.parse(now) - days * day).toISOString();

const records = [
  { capsuleId: 'c1', bookId: 'book-demo', lastTouchedAt: now, useCount: 0 },
  { capsuleId: 'c2', bookId: 'book-demo', lastTouchedAt: ago(2), useCount: 4 },
  { capsuleId: 'c3', bookId: 'book-demo', lastTouchedAt: ago(9), useCount: 5 },
  { capsuleId: 'c4', bookId: 'book-demo', lastTouchedAt: ago(21), useCount: 0 },
];

const view = buildHotLayer({ records, now });
console.log(`固定时刻：${now}`);
for (const id of ['c1', 'c2', 'c3', 'c4']) {
  const rec = view.records.get(id);
  console.log(`${id}：R=${rec.weight.toFixed(3)}｜层=${LAYER_LABELS[rec.layer]}`);
}
console.log(`搜索顺序（热→冷，快忘了层不注入）：${searchRecords(view).map((r) => r.capsuleId).join(' > ')}`);
console.log(`快忘了层只保留不删：${recordsInLayer(view, LAYER.FADING).map((r) => r.capsuleId).join(',')}`);

const touched = touch(view.records.get('c4'), now);
const after = buildHotLayer({
  records: [records[0], records[1], records[2], touched],
  now,
}).records.get('c4');
console.log(
  `呼应 c4：useCount ${view.records.get('c4').useCount} → ${after.useCount}，` +
  `lastTouchedAt=${after.lastTouchedAt}，层=${LAYER_LABELS[after.layer]}`
);
