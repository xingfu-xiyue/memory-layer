// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFFECT_WEIGHT,
  EVENT_MIN_SCORE,
  TIME_WEIGHT,
  detectMoods,
  parseQueryTimes,
  scoreAffect,
  scoreTime,
  searchThreeRoute,
  shanghaiParts,
  tokenize,
} from './three-route.mjs';

function memory(books, capsules) {
  return { schemaVersion: 1, books, capsules };
}

function book(id, top, extra = {}) {
  return { id, title: id, shelf: '手/craft', stack: [top], top, links: [], ...extra };
}

function cap(id, what, extra = {}) {
  return {
    id,
    at: '2026-01-01',
    what,
    status: 'active',
    nodeState: '未完成',
    ref: 'demo#1',
    bookId: 'book',
    ...extra,
  };
}

test('切词：空白 / 标点切词，中文补字符二元组，英文小写', () => {
  assert.deepEqual(tokenize('周报 周四'), ['周报', '周四']);
  assert.deepEqual(tokenize('周报周四'), ['周报周四', '周报', '报周', '周四']);
  assert.ok(tokenize('部署，API 端口').includes('api'));
  assert.ok(tokenize('部署，API 端口').includes('端口'));
  assert.ok(tokenize('什么时候部署').includes('部署'));
});

test('只读栈顶 active：旧版本不召回，非 active 栈顶跳过', () => {
  const m = memory(
    [
      book('book-weekly', 'c2', { stack: ['c1', 'c2'] }),
      book('book-dead', 'c3'),
    ],
    [
      cap('c1', '周报改成周五发送', { at: '2026-01-02' }),
      cap('c2', '周报改成周四发送', { at: '2026-01-09' }),
      cap('c3', '周报改成周四发送', { at: '2026-01-09', status: 'superseded' }),
    ]
  );
  const hits = searchThreeRoute(m, '周报 周四');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].capsule.id, 'c2');
  assert.equal(hits[0].eventScore, 1);
  // 旧版的关键词不在任何栈顶里
  assert.deepEqual(searchThreeRoute(m, '周五'), []);
});

test('事件 0.6 门槛：等于 0.6 算候选，低于不算；门槛可配置', () => {
  const m = memory(
    [book('b-edge', 'c-edge'), book('b-low', 'c-low')],
    [
      cap('c-edge', '周报 周四 苹果'),
      cap('c-low', '周报 周四'),
    ]
  );
  const query = '周报 周四 苹果 香蕉 橘子'; // 5 个查询词
  const hits = searchThreeRoute(m, query);
  assert.equal(EVENT_MIN_SCORE, 0.6);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].capsule.id, 'c-edge');
  assert.equal(hits[0].eventScore, 0.6);
  // 放宽门槛后 0.4 的弱命中也可进候选
  const relaxed = searchThreeRoute(m, query, { minEventScore: 0.4 });
  assert.deepEqual(relaxed.map((h) => h.capsule.id), ['c-edge', 'c-low']);
  assert.equal(relaxed[1].eventScore, 0.4);
});

test('中文 bigram 命中：整词没连续出现，靠二元组过门槛', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '周报改成周四发送')]);
  // token 集：周报周四 / 周报 / 报周 / 周四；命中的是「周报」「周四」→ 2/4 = 0.5
  assert.equal(searchThreeRoute(m, '周报周四').length, 0);
  const hits = searchThreeRoute(m, '周报周四', { minEventScore: 0.5 });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].eventScore, 0.5);
});

test('英文转小写匹配', () => {
  const m = memory([book('b-deploy', 'd1')], [cap('d1', '部署用 API 监听 8080 端口', { tags: ['接口'] })]);
  assert.equal(searchThreeRoute(m, 'api 端口')[0]?.capsule.id, 'd1');
  assert.equal(searchThreeRoute(m, 'API')[0]?.eventScore, 1);
});

test('情感不能单独命中：feel 命中但事件分不过门槛仍返回空', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '无关内容', { feel: '开心', at: '2026-01-09' })]);
  assert.equal(scoreAffect('开心', detectMoods('开心')), 1);
  assert.deepEqual(searchThreeRoute(m, '开心'), []);
});

test('时间不能单独命中：at 命中但事件分不过门槛仍返回空', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '无关内容', { at: '2026-01-09' })]);
  const items = parseQueryTimes('1月9日', new Date('2026-02-01T00:00:00Z'));
  assert.equal(scoreTime('2026-01-09', items), 1);
  assert.deepEqual(searchThreeRoute(m, '1月9日'), []);
});

test('情感 / 时间只在事件候选内加分：事件分不够时加了分也不出现', () => {
  const m = memory(
    [book('b1', 'c1')],
    [cap('c1', '周报改成周四发送', { feel: '开心', at: '2026-01-09' })]
  );
  // 查询 3 词，事件 hay 只命中「周报」→ 1/3 = 0.33，远低于 0.6；情感、时间都匹配也不进候选
  const hits = searchThreeRoute(m, '周报 开心 1月9日');
  assert.deepEqual(hits, []);
});

test('情感加分改变排序：仅 feel 命中者反超（权重 0.15）', () => {
  const m = memory(
    [book('a-plain', 'c-plain'), book('b-happy', 'c-happy')],
    [
      cap('c-plain', '周报改成周四发送', { feel: '平静', at: '2026-01-09' }),
      cap('c-happy', '周报改成周四发送', { feel: '开心', at: '2026-01-09' }),
    ]
  );
  // 不带情感词：同分同 at → book.id 升序，a-plain 在前
  assert.deepEqual(searchThreeRoute(m, '周报 周四').map((h) => h.book.id), ['a-plain', 'b-happy']);
  const hits = searchThreeRoute(m, '周报 周四 开心');
  assert.deepEqual(hits.map((h) => h.book.id), ['b-happy', 'a-plain']);
  assert.equal(hits[0].affectScore, 1);
  assert.equal(hits[1].affectScore, 0);
  assert.equal(hits[0].score, hits[0].eventScore + AFFECT_WEIGHT);
});

test('时间加分改变排序：at 命中查询日期者反超（权重 0.05）', () => {
  const m = memory(
    [book('a-hit', 'c-hit'), book('b-late', 'c-late')],
    [
      cap('c-hit', '周报改成周四发送', { at: '2026-01-09' }),
      cap('c-late', '周报改成周四发送', { at: '2026-01-10' }),
    ]
  );
  // 不带日期：同分按 at 降序，1 月 10 日的 b-late 在前
  assert.deepEqual(searchThreeRoute(m, '周报 周四').map((h) => h.book.id), ['b-late', 'a-hit']);
  const hits = searchThreeRoute(m, '周报 周四 1月9日');
  assert.deepEqual(hits.map((h) => h.book.id), ['a-hit', 'b-late']);
  assert.equal(hits[0].timeScore, 1);
  assert.equal(hits[1].timeScore, 0);
  assert.equal(hits[0].score, hits[0].eventScore + TIME_WEIGHT);
});

test('时间按 Asia/Shanghai 切：同一时刻 UTC 与 +08 的日期 / 时段不同，不依赖机器时区', () => {
  const utc = shanghaiParts('2026-01-09T23:30:00Z');
  assert.equal(utc.ymd, '2026-01-10');
  assert.equal(utc.hour, 7);
  assert.equal(utc.tod, '早');

  const local = shanghaiParts('2026-01-09T22:30:00'); // 不带时区 = 上海本地时间
  assert.equal(local.ymd, '2026-01-09');
  assert.equal(local.hour, 22);
  assert.equal(local.tod, '晚');

  const dateOnly = shanghaiParts('2026-01-09');
  assert.equal(dateOnly.ymd, '2026-01-09');
  assert.equal(dateOnly.hour, null);
  assert.equal(dateOnly.tod, '');

  const m = memory(
    [book('b-utc', 'c-utc'), book('b-local', 'c-local')],
    [
      cap('c-utc', '周报改成周四发送', { at: '2026-01-09T23:30:00Z' }),
      cap('c-local', '周报改成周四发送', { at: '2026-01-09T22:30:00' }),
    ]
  );
  // UTC 那天 23:30 已是上海 1 月 10 日早上
  assert.deepEqual(searchThreeRoute(m, '周报 周四 1月10日').map((h) => h.book.id), ['b-utc', 'b-local']);
  assert.deepEqual(searchThreeRoute(m, '周报 周四 1月9日').map((h) => h.book.id), ['b-local', 'b-utc']);
  // 时段词：早上命中 b-utc（上海 07:30），晚上命中 b-local（上海 22:30）
  const morning = searchThreeRoute(m, '周报 周四 早上');
  assert.deepEqual(morning.map((h) => h.book.id), ['b-utc', 'b-local']);
  assert.equal(morning[0].timeScore, 0.6);
  const evening = searchThreeRoute(m, '周报 周四 晚上');
  assert.deepEqual(evening.map((h) => h.book.id), ['b-local', 'b-utc']);
  assert.equal(evening[0].timeScore, 0.6);
});

test('时间粒度：日 / 月 > 早中晚 > 年，命中多项取最高不叠加', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '周报改成周四发送', { at: '2026-01-09' })]);
  const at = '2026-01-09';
  const day = searchThreeRoute(m, '周报 周四 1月9日')[0];
  assert.equal(day.timeScore, 1);
  const month = searchThreeRoute(m, '周报 周四 2026年1月')[0];
  assert.equal(month.timeScore, 1);
  const monthOnly = searchThreeRoute(m, '周报 周四 1月')[0];
  assert.equal(monthOnly.timeScore, 1);
  const year = searchThreeRoute(m, '周报 周四 2026年')[0];
  assert.equal(year.timeScore, 0.3);
  // 纯日期没有时段信息，时段词不命中
  assert.equal(searchThreeRoute(m, '周报 周四 早上')[0].timeScore, 0);
  // 同一条 at 的时段由上海本地时间给出
  assert.equal(scoreTime('2026-01-09T07:30:00', parseQueryTimes('早上')), 0.6);
  assert.equal(scoreTime('2026-01-09T07:30:00', parseQueryTimes('1月9日 早上')), 1);
  assert.equal(scoreTime(at, parseQueryTimes('1月9日 早上')), 1);
});

test('相对日按上海日期解析，now 可注入（跨日边界）', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '周报改成周四发送', { at: '2026-01-09' })]);
  // 上海 2026-01-09 23:59（UTC 15:59）→ 今天 = 1 月 9 日，日匹配
  const late = searchThreeRoute(m, '周报 周四 今天', { now: '2026-01-09T15:59:00Z' })[0];
  assert.equal(late.timeScore, 1);
  // 上海 2026-01-10 00:00（UTC 16:00）→ 今天 = 1 月 10 日，日不匹配
  const next = searchThreeRoute(m, '周报 周四 今天', { now: '2026-01-09T16:00:00Z' })[0];
  assert.equal(next.timeScore, 0);
});

test('确定性排序：总分降序 → at 降序 → book.id 升序 → capsule.id 升序', () => {
  const m = memory(
    [
      book('b-c', 'c-c', { stack: ['c-c'] }),
      book('b-b', 'c-b', { stack: ['c-b'] }),
      book('b-a', 'c-a', { stack: ['c-a'] }),
    ],
    [
      cap('c-c', '周报', { at: '2026-01-03' }),
      cap('c-b', '周报', { at: '2026-01-02' }),
      cap('c-a', '周报', { at: '2026-01-02' }),
    ]
  );
  const ids = searchThreeRoute(m, '周报').map((h) => h.book.id);
  assert.deepEqual(ids, ['b-c', 'b-a', 'b-b']);
  assert.deepEqual(searchThreeRoute(m, '周报').map((h) => h.book.id), ids);

  // 同书 id（数据里重复 id 不合校验，但纯函数排序仍需确定）时由 capsule.id 兜底
  const dup = memory(
    [book('same', 'z'), book('same', 'a')],
    [cap('z', '周报'), cap('a', '周报')]
  );
  assert.deepEqual(searchThreeRoute(dup, '周报').map((h) => h.capsule.id), ['a', 'z']);
});

test('topK：默认 5；非法回退 5；0 返回空', () => {
  const books = [];
  const caps = [];
  for (let i = 0; i < 7; i += 1) {
    books.push(book(`b${i}`, `c${i}`));
    caps.push(cap(`c${i}`, '周报'));
  }
  const m = memory(books, caps);
  assert.deepEqual(searchThreeRoute(m, '周报').map((h) => h.book.id), ['b0', 'b1', 'b2', 'b3', 'b4']);
  assert.deepEqual(searchThreeRoute(m, '周报', { topK: 2 }).map((h) => h.book.id), ['b0', 'b1']);
  assert.deepEqual(searchThreeRoute(m, '周报', { topK: 0 }), []);
  assert.equal(searchThreeRoute(m, '周报', { topK: -1 }).length, 5);
  assert.equal(searchThreeRoute(m, '周报', { topK: 1.5 }).length, 5);
  assert.equal(searchThreeRoute(m, '周报', { topK: '2' }).length, 5);
});

test('空查询返回 []；返回命中副本，不改原 memory', () => {
  const m = memory([book('b1', 'c1')], [cap('c1', '周报改成周四发送')]);
  assert.deepEqual(searchThreeRoute(m, ''), []);
  assert.deepEqual(searchThreeRoute(m, '   '), []);
  assert.deepEqual(searchThreeRoute(m, undefined), []);
  const hits = searchThreeRoute(m, '周报');
  assert.equal(hits.length, 1);
  hits[0].capsule.what = '被调用者改了';
  hits[0].book.title = '被调用者改了';
  assert.equal(m.capsules[0].what, '周报改成周四发送');
  assert.equal(m.books[0].title, 'b1');
});
