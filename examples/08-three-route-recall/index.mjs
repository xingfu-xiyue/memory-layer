// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 08 · 三路索引召回：事件分过门槛后，情感（feel）与时间（at）只在候选内加分，能改变排序。
import { emptyMemory, appendCapsule } from '../../reference/core/memory.mjs';
import { searchThreeRoute } from '../../reference/index/three-route.mjs';

let memory = emptyMemory();
memory = appendCapsule(memory, {
  book: { id: 'book-a', title: '周报发送时间', shelf: '手/craft' },
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', feel: '平静', ref: 'session-demo#10' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-a' },
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', feel: '开心', ref: 'session-demo#12' },
});
memory = appendCapsule(memory, {
  book: { id: 'book-b', title: '周报发送时间（另一本）', shelf: '手/craft' },
  capsule: { id: 'c3', at: '2026-01-10', what: '周报改成周四发送', feel: '平静', ref: 'session-demo#13' },
});

function printHits(query, hits, note = '') {
  console.log(`查询「${query}」：${hits.length} 条${note}`);
  hits.forEach((hit, i) => {
    console.log(
      `${i + 1}. ${hit.book.id}｜${hit.capsule.id}｜事件 ${hit.eventScore.toFixed(3)}` +
        `｜情感 ${hit.affectScore.toFixed(3)}｜时间 ${hit.timeScore.toFixed(3)}｜总分 ${hit.score.toFixed(3)}`
    );
  });
}

// 同分同事件：按 at 降序，1 月 10 日的 book-b 在前
printHits('周报 周四', searchThreeRoute(memory, '周报 周四'));
// 时间路：查询里的 1 月 9 日只给 book-a 加 0.05，book-a 反超
printHits('周报 周四 1月9日', searchThreeRoute(memory, '周报 周四 1月9日'), '（时间加分）');
// 情感路：查询里的「开心」只给 feel=开心 的 book-a 加 0.15，book-a 反超
printHits('周报 周四 开心', searchThreeRoute(memory, '周报 周四 开心'), '（情感加分）');
// 事件分 0.5 < 0.6，不过门槛；旧顶 c1 也不在召回里
printHits('周报 周五', searchThreeRoute(memory, '周报 周五'));
// 情感命中但事件分 0：不能单独召回
printHits('开心', searchThreeRoute(memory, '开心'), '（情感不能单独命中）');
// 时间命中但事件分 0：不能单独召回
printHits('1月9日 早上', searchThreeRoute(memory, '1月9日 早上'), '（时间不能单独命中）');
