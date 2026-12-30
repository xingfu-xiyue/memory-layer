// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/index/three-route.mjs
// 三路索引的确定性参考实现（事件 / 情感 / 时间），对应 docs/03-记忆.md §5.1。
// - 只读每本书的栈顶胶囊（book.top），且栈顶必须 status === 'active'；同一本书只取栈顶；
// - 事件路：空白 / 标点切词，中文再补字符二元组，英文转小写；相似度 = 命中词数 / 查询词数；
//   事件分 >= EVENT_MIN_SCORE（默认 0.6）才算候选；
// - 情感路（胶囊 feel）与时间路（胶囊 at）只在事件候选内加分，权重 0.15 / 0.05，不能单独命中；
// - 时间按 Asia/Shanghai（固定 UTC+8，不依赖机器时区 / Intl）切分，粒度 日 / 月 > 早中晚 > 年；
// - 排序：总分降序 → 胶囊 at 降序 → book.id 升序 → capsule.id 升序；
// - 返回命中副本，不改传入的 memory；空查询返回 []。

export const DEFAULT_TOP_K = 5;
export const EVENT_MIN_SCORE = 0.6;
export const AFFECT_WEIGHT = 0.15;
export const TIME_WEIGHT = 0.05;
export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

const SEPARATORS = /[\s,，。.？?、;；:：!！]+/u;
const HAN_RUN = /\p{Script=Han}+/gu;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---- 切词（与 reference/recall 同口径：空白 / 标点切词、中文补二元组、英文小写） ----

/**
 * 切查询 / 文本为词集：按空白和标点切分；每段本身作为词，中文连续串再补字符二元组；英文小写。
 * 不把整条含空白的查询另当一个词，所以「周报 周四」是两个查询词（docs §5.1 的例子）。
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  const tokens = new Set();
  for (const part of String(text ?? '').toLowerCase().split(SEPARATORS).filter(Boolean)) {
    tokens.add(part);
    for (const run of part.match(HAN_RUN) ?? []) {
      for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
    }
  }
  return [...tokens];
}

function hayOf(capsule) {
  const tags = Array.isArray(capsule?.tags) ? capsule.tags : [];
  return [capsule?.what, ...tags]
    .filter((value) => typeof value === 'string' && value)
    .join(' ')
    .toLowerCase();
}

// ---- 情感路：查询词与胶囊 feel 的心情四值重合度 ----

/** 心情四值（闭集），以及插件自带词表：按子串匹配，宁可少加不凭情绪猜。 */
export const AFFECT_MOODS = Object.freeze(['暖', '甜', '难过', '精神']);
export const AFFECT_TERMS = Object.freeze({
  暖: Object.freeze(['暖', '安心', '踏实', '温柔', '被爱', '窝心', '暖心']),
  甜: Object.freeze(['甜', '开心', '高兴', '喜欢', '得意', '期待', '兴奋', '幸福']),
  难过: Object.freeze(['难过', '伤心', '委屈', '失落', '难受', '想哭', '心酸', '沮丧', '心疼']),
  精神: Object.freeze(['精神', '有劲', '清醒', '专注', '有干劲', '来劲', '提神']),
});

/**
 * 从一段文本里识别心情四值（闭集，按词表子串匹配，一个心情只记一次）。
 * @param {string} text
 * @returns {Set<string>}
 */
export function detectMoods(text) {
  const s = String(text ?? '');
  const moods = new Set();
  if (!s) return moods;
  for (const mood of AFFECT_MOODS) {
    if (AFFECT_TERMS[mood].some((term) => s.includes(term))) moods.add(mood);
  }
  return moods;
}

/**
 * 情感匹配分：交集 / 查询心情数，压到 [0, 1]；没有查询心情或胶囊 feel 没心情 → 0。
 * @param {string} feel 胶囊的 feel
 * @param {Set<string>|string[]} queryMoods detectMoods(query) 的结果
 * @returns {number}
 */
export function scoreAffect(feel, queryMoods) {
  let qm;
  if (queryMoods instanceof Set) qm = queryMoods;
  else if (Array.isArray(queryMoods)) qm = new Set(queryMoods);
  else return 0;
  if (qm.size === 0) return 0;
  const capMoods = detectMoods(typeof feel === 'string' ? feel : '');
  if (capMoods.size === 0) return 0;
  let hits = 0;
  for (const mood of qm) if (capMoods.has(mood)) hits += 1;
  const score = hits / qm.size;
  return Number.isFinite(score) && score > 0 ? Math.min(1, score) : 0;
}

// ---- 时间路：Asia/Shanghai（固定 UTC+8）、日 / 月 > 早中晚 > 年 ----

/** 时间粒度分：日 / 月 1，早中晚 0.6，年 0.3（命中多项取最高，不叠加）。 */
export const TIME_SCORE = Object.freeze({ day: 1, month: 1, tod: 0.6, year: 0.3 });

const TOD = Object.freeze({ MORNING: '早', NOON: '中', EVENING: '晚', NIGHT: '夜' });
const LOCAL_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function validYmd(y, m, d) {
  const yy = Number(y);
  const mm = Number(m);
  const dd = Number(d);
  if (!Number.isInteger(yy) || yy < 1000 || yy > 9999) return null;
  if (!Number.isInteger(mm) || mm < 1 || mm > 12) return null;
  if (!Number.isInteger(dd) || dd < 1 || dd > 31) return null;
  const dt = new Date(Date.UTC(yy, mm - 1, dd));
  if (dt.getUTCFullYear() !== yy || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return null;
  return `${yy}-${pad2(mm)}-${pad2(dd)}`;
}

/** 小时 → 时段：早 [5,11) / 中 [11,17) / 晚 [17,23) / 夜 [23,5)。 */
export function todOfHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return '';
  if (h >= 5 && h < 11) return TOD.MORNING;
  if (h >= 11 && h < 17) return TOD.NOON;
  if (h >= 17 && h < 23) return TOD.EVENING;
  return TOD.NIGHT;
}

function partsFromMs(ms) {
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = d.getUTCHours();
  return {
    year,
    month,
    day,
    hour,
    tod: todOfHour(hour),
    ymd: `${year}-${month}-${day}`,
    md: `${month}-${day}`,
    ym: `${year}-${month}`,
  };
}

/**
 * 任意时间输入 → Asia/Shanghai 字段；非法返回 null。
 * - 纯日期 YYYY-MM-DD：按上海当日切，hour = null、tod = ''（纯日期没有时段信息）；
 * - 不带时区的 YYYY-MM-DDTHH:mm[:ss]：按上海本地时间解释；
 * - 带 Z / ±HH:MM 或 Date / 毫秒：按绝对时刻换算到上海；全程用 UTC 字段，不依赖机器时区。
 * @param {string|number|Date} input
 * @returns {{year:number, month:string, day:string, hour:number|null, tod:string,
 *   ymd:string, md:string, ym:string}|null}
 */
export function shanghaiParts(input) {
  if (typeof input === 'string') {
    const s = input.trim();
    let m = LOCAL_DATE_RE.exec(s);
    if (m) {
      const ymd = validYmd(m[1], m[2], m[3]);
      if (!ymd) return null;
      const [year, month, day] = ymd.split('-');
      return {
        year: Number(year),
        month,
        day,
        hour: null,
        tod: '',
        ymd,
        md: `${month}-${day}`,
        ym: `${year}-${month}`,
      };
    }
    m = LOCAL_DATETIME_RE.exec(s);
    if (m) {
      const ymd = validYmd(m[1], m[2], m[3]);
      const hour = Number(m[4]);
      const minute = Number(m[5]);
      const second = m[6] === undefined ? 0 : Number(m[6]);
      if (!ymd || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
      if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
      if (!Number.isInteger(second) || second < 0 || second > 59) return null;
      const [year, month, day] = ymd.split('-');
      return {
        year: Number(year),
        month,
        day,
        hour,
        tod: todOfHour(hour),
        ymd,
        md: `${month}-${day}`,
        ym: `${year}-${month}`,
      };
    }
    if (!s) return null;
  }
  const date = input instanceof Date ? input : new Date(input);
  const ms = date.getTime();
  return Number.isFinite(ms) ? partsFromMs(ms) : null;
}

const CN_MONTH = Object.freeze({
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  十: 10, 十一: 11, 十二: 12,
});

function parseMonthToken(token) {
  const s = String(token);
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 12 ? pad2(n) : null;
  }
  const n = CN_MONTH[s];
  return n ? pad2(n) : null;
}

const MONTH_TOKEN = '(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])';
const ISO_DAY_RE = /(\d{4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/g;
const CN_FULL_DAY_RE = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
const MONTH_DAY_RE = new RegExp(`(${MONTH_TOKEN})\\s*月\\s*(\\d{1,2})\\s*[日号]`, 'g');
const MONTH_RE = new RegExp(`(?:(\\d{4})\\s*年\\s*)?(${MONTH_TOKEN})\\s*月(?!\\s*点)`, 'g');
const TOD_TERMS = [
  [TOD.MORNING, ['早上', '早晨', '清早', '清晨', '上午']],
  [TOD.NOON, ['中午', '正午', '午后', '下午']],
  [TOD.EVENING, ['傍晚', '晚上', '晚间', '今晚']],
  [TOD.NIGHT, ['深夜', '半夜', '午夜', '凌晨', '夜里']],
];
const RELATIVE_DAYS = [
  ['今天', 0],
  ['明天', 1],
  ['昨天', -1],
  ['后天', 2],
  ['前天', -2],
];

/**
 * 从查询文本解析时间表达 → [{ gran: 'day'|'month'|'tod'|'year', key }]。
 * key 形态：day 为 YYYY-MM-DD 或 MM-DD；month 为 YYYY-MM 或 MM；tod 为 早/中/晚/夜；year 为 YYYY。
 * 不认识的表达直接忽略；相对日（今天 / 昨天 / 今晚…）按上海日期、可注入 now。
 * @param {string} query
 * @param {string|number|Date} [now]
 * @returns {Array<{gran:string, key:string}>}
 */
export function parseQueryTimes(query, now = new Date()) {
  const text = String(query ?? '');
  if (!text) return [];
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  if (!Number.isFinite(nowMs)) return [];
  const nowParts = partsFromMs(nowMs);

  const items = new Map();
  const add = (gran, key) => {
    if (!key) return;
    const id = `${gran}|${key}`;
    if (!items.has(id)) items.set(id, { gran, key });
  };

  let yearValue = null;
  const mYear = text.match(/(\d{4})\s*年/);
  if (mYear) yearValue = Number(mYear[1]);
  else if (text.includes('去年')) yearValue = nowParts.year - 1;
  else if (text.includes('前年')) yearValue = nowParts.year - 2;
  else if (text.includes('今年')) yearValue = nowParts.year;

  let masked = text;
  const mask = (re, handler) => {
    masked = masked.replace(re, (...args) => {
      try {
        handler(args);
      } catch {
        /* 单个片段解析失败不影响其它表达 */
      }
      return ' '.repeat(String(args[0]).length);
    });
  };

  // 1) 绝对日期：YYYY-MM-DD / YYYY/M/D / YYYY年M月D日
  mask(ISO_DAY_RE, (a) => {
    const ymd = validYmd(a[1], a[2], a[3]);
    if (ymd) add('day', ymd);
  });
  mask(CN_FULL_DAY_RE, (a) => {
    const ymd = validYmd(a[1], a[2], a[3]);
    if (ymd) add('day', ymd);
  });

  // 2) 月日：不带年 → 记 MM-DD（跨年同月同日也算日子命中）；带年 → 补全 YYYY-MM-DD
  mask(MONTH_DAY_RE, (a) => {
    const month = parseMonthToken(a[1]);
    const day = Number(a[2]);
    if (!month || !Number.isInteger(day) || day < 1 || day > 31) return;
    if (yearValue != null) {
      const ymd = validYmd(yearValue, month, day);
      if (ymd) add('day', ymd);
      return;
    }
    if (validYmd(2024, month, day)) add('day', `${month}-${pad2(day)}`);
  });

  // 3) 只有月份（月日已被遮住，不会重复命中；月后不能跟「点」，12点半是钟点不是月份）
  mask(MONTH_RE, (a) => {
    const month = parseMonthToken(a[2]);
    if (!month) return;
    const year = a[1] ? Number(a[1]) : yearValue;
    add('month', year != null ? `${year}-${month}` : month);
  });

  // 4) 相对日（按上海日期；用 UTC 日期字段加减，不依赖机器时区）
  const addRelativeDay = (offset) => {
    const dt = new Date(Date.UTC(nowParts.year, Number(nowParts.month) - 1, Number(nowParts.day) + offset));
    const m = pad2(dt.getUTCMonth() + 1);
    const d = pad2(dt.getUTCDate());
    add('day', `${dt.getUTCFullYear()}-${m}-${d}`);
    add('day', `${m}-${d}`);
  };
  for (const [word, offset] of RELATIVE_DAYS) {
    if (text.includes(word)) addRelativeDay(offset);
  }
  if (text.includes('今晚')) {
    addRelativeDay(0);
    add('tod', TOD.EVENING);
  }
  if (text.includes('今早')) {
    addRelativeDay(0);
    add('tod', TOD.MORNING);
  }
  if (text.includes('昨晚')) {
    addRelativeDay(-1);
    add('tod', TOD.EVENING);
  }

  // 5) 时段词
  for (const [tod, words] of TOD_TERMS) {
    if (words.some((w) => text.includes(w))) add('tod', tod);
  }

  // 6) 年（显式年份或今年 / 去年 / 前年）
  if (yearValue != null) add('year', String(yearValue));

  return [...items.values()];
}

function matchTime(parts, item) {
  if (!item || typeof item !== 'object') return 0;
  const { gran, key } = item;
  if (typeof key !== 'string' || !key) return 0;
  if (gran === 'day') return parts.ymd === key || parts.md === key ? TIME_SCORE.day : 0;
  if (gran === 'month') return parts.ym === key || parts.month === key ? TIME_SCORE.month : 0;
  if (gran === 'tod') return parts.tod !== '' && parts.tod === key ? TIME_SCORE.tod : 0;
  if (gran === 'year') return String(parts.year) === key ? TIME_SCORE.year : 0;
  return 0;
}

/**
 * 时间匹配分：对所有查询时间项逐项比对，取最高粒度分（不叠加），值域 {0, 0.3, 0.6, 1}。
 * @param {string|number|Date} at 胶囊的 at
 * @param {Array<{gran:string, key:string}>} items parseQueryTimes 的结果
 * @returns {number}
 */
export function scoreTime(at, items) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const parts = shanghaiParts(at);
  if (!parts) return 0;
  let best = 0;
  for (const item of items) {
    const s = matchTime(parts, item);
    if (s > best) best = s;
  }
  return best;
}

// ---- 三路召回 ----

/**
 * 三路召回：只读每本书栈顶（active）；事件分过门槛后，在候选内加情感 / 时间分再排序。
 * @param {{books?:Array, capsules?:Array}} memory
 * @param {string} query
 * @param {object} [options]
 * @param {number} [options.topK=5] 返回条数；非整数 / 负数回退默认 5，0 返回空
 * @param {number} [options.minEventScore=0.6] 事件候选门槛（规范化分，非有限数回退 0.6）
 * @param {number} [options.affectWeight=0.15]
 * @param {number} [options.timeWeight=0.05]
 * @param {string|number|Date} [options.now] 时间路解析相对日的当前时刻（缺省现在）
 * @returns {Array<{book:object, capsule:object, eventScore:number, affectScore:number,
 *   timeScore:number, score:number}>}
 */
export function searchThreeRoute(memory, query, options = {}) {
  const q = String(query ?? '').trim();
  if (!q) return [];
  const tokens = tokenize(q);
  if (tokens.length === 0) return [];

  const opts = options ?? {};
  const topKRaw = opts.topK;
  const limit = Number.isInteger(topKRaw) && topKRaw >= 0 ? topKRaw : DEFAULT_TOP_K;
  if (limit === 0) return [];
  const minRaw = Number(opts.minEventScore);
  const minEventScore = Number.isFinite(minRaw) ? minRaw : EVENT_MIN_SCORE;
  const affectWeightRaw = Number(opts.affectWeight);
  const affectWeight = Number.isFinite(affectWeightRaw) ? affectWeightRaw : AFFECT_WEIGHT;
  const timeWeightRaw = Number(opts.timeWeight);
  const timeWeight = Number.isFinite(timeWeightRaw) ? timeWeightRaw : TIME_WEIGHT;

  const qMoods = detectMoods(q);
  const timeItems = parseQueryTimes(q, opts.now ?? new Date());

  const capsules = Array.isArray(memory?.capsules) ? memory.capsules : [];
  const capsuleById = new Map();
  for (const c of capsules) {
    if (c && typeof c.id === 'string' && !capsuleById.has(c.id)) capsuleById.set(c.id, c);
  }

  const hits = [];
  for (const book of memory?.books ?? []) {
    if (!book || typeof book !== 'object') continue;
    const capsule = capsuleById.get(book.top);
    if (!capsule || capsule.status !== 'active') continue;

    const hay = hayOf(capsule);
    let matched = 0;
    for (const token of tokens) if (hay.includes(token)) matched += 1;
    const eventScore = matched / tokens.length;
    // 门槛只卡事件分：情感 / 时间不能把事件不过门槛的书拉进候选。
    if (eventScore < minEventScore) continue;

    const affectScore = scoreAffect(capsule.feel, qMoods);
    const timeScore = scoreTime(capsule.at, timeItems);
    const score = eventScore + affectWeight * affectScore + timeWeight * timeScore;
    if (!Number.isFinite(score)) continue;

    // 返回副本：调用者修改命中结果不影响原记忆快照。
    hits.push({
      book: structuredClone(book),
      capsule: structuredClone(capsule),
      eventScore,
      affectScore,
      timeScore,
      score,
    });
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      cmp(String(b.capsule.at ?? ''), String(a.capsule.at ?? '')) ||
      cmp(String(a.book.id), String(b.book.id)) ||
      cmp(String(a.capsule.id), String(b.capsule.id))
  );
  return hits.slice(0, limit);
}
