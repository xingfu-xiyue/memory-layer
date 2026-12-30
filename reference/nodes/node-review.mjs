// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/nodes/node-review.mjs
// 待节点复查的纯逻辑：行列表 → 按 sessionId 分组（过滤主窗）→ 调模型找转变点 →
// 严格校验全量连续覆盖 → 输出待节点对象。本模块不落盘、不碰任何记忆数据；
// 写队列由调用方用 pending-nodes.mjs 完成。
//
// 规则（与 docs/03-记忆.md §4 对应）：
//   - 主窗 id 由配置给；解析不到主窗（空 / 缺失）时不收集原料，也不调模型；
//   - 每批只放一个会话（seq 只在会话内唯一），节点带源 sessionId；
//   - 模型只找对话分界 / 转变点，输出 { segments: [{ seqFrom, seqTo, hint }] }；
//     hint 是定位短摘要，不是记忆（即便模型夹带 what/feel，也不会进节点）；
//   - 分段必须全量、连续、按序覆盖整批（首段从第一行起、末段到末行止、无缺口无重叠），
//     否则整批 fallback 成一条覆盖全批的 pending 节点；
//   - 坏行 / 重复行跳过并计数；每组行数超过上限时只处理前 maxRowsPerBatch 行，
//     余下由调用方的游标留到下一拍（truncatedRows 记数）；
//   - 模型抛错 / 非 JSON / 截断（JSON 不完整）→ 整批 fallback。

import { MAX_HINT_CHARS, normalizeHint, pendingNodeId } from './pending-nodes.mjs';

export const NODE_BOUNDARY_MAX_ROWS_PER_BATCH = 200;

export const NODE_BOUNDARY_SYSTEM_PROMPT = `你是对话分段器：先找对话里的「转变点」，把输入的行切成若干相邻段落。
输入是一次扫描里同一个会话的新行（每行一个 JSON：seq 是 userSeq 锚点，at 是时间，user 与 reply 是原文）。
分段硬性要求：
1. segments 按 seq 升序、相邻、无缝隙、无重叠；第一段的 seqFrom 等于输入第一行的 seq，最后一段的 seqTo 等于输入最后一行的 seq；
2. 必须覆盖输入的每一行，全量、不丢行；seqFrom / seqTo 只能是输入里出现过的 seq；
3. 每段给一个不超过 ${MAX_HINT_CHARS} 字的 hint：只用于定位这一段的短摘要，不是记忆，不要写 what / feel / 事实 / 感受总结；
4. 只输出 JSON，不要任何别的文字。格式：{"segments":[{"seqFrom":1,"seqTo":5,"hint":"短摘要"}]}`;

/** 给模型的输入：只放一个会话的行，并明确「全量、不丢行」。 */
export function buildNodeBoundaryPrompt({ rows, sessionId = null } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const lines = list.map((r) =>
    JSON.stringify({
      seq: r.userSeq,
      at: r.at ?? null,
      user: r.user ?? '',
      reply: r.reply ?? '',
    })
  );
  const user = [
    `会话：${sessionId ?? ''}`,
    `共 ${list.length} 行；必须全量分段、不丢行，首段从第一行 seq 起，末段到最后一行 seq 止。`,
    '输入行（每行一个 JSON）：',
    ...lines,
    `只输出 JSON：{"segments":[{"seqFrom":N,"seqTo":N,"hint":"≤${MAX_HINT_CHARS}字定位短摘要"}]}`,
  ].join('\n');
  return { system: NODE_BOUNDARY_SYSTEM_PROMPT, user };
}

function normalizeRow(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : '';
  if (!sessionId) return null;
  if (!Number.isInteger(raw.userSeq) || raw.userSeq < 0) return null;
  const reply =
    typeof raw.reply === 'string' ? raw.reply : typeof raw.assistant === 'string' ? raw.assistant : '';
  return {
    sessionId,
    userSeq: raw.userSeq,
    replySeq: Number.isInteger(raw.replySeq) && raw.replySeq >= 0 ? raw.replySeq : null,
    at: typeof raw.at === 'string' ? raw.at : null,
    user: typeof raw.user === 'string' ? raw.user : '',
    reply,
  };
}

/**
 * 按 sessionId 分组并过滤主窗（masterSessionId 为空时不做主窗过滤；
 * reviewRows 入口会先拒绝空主窗，不会走到这里）。
 * - 坏行（非对象、缺 sessionId、userSeq 不是非负整数）跳过并计入 badRows；
 * - 主窗行跳过并计入 masterRows；
 * - 同会话重复 userSeq：保留先出现的一行，其余跳过并计入 duplicateRows；
 * - 每组按 userSeq 升序。
 * @returns {{groups: Array<{sessionId: string, rows: object[]}>, stats: {badRows:number, duplicateRows:number, masterRows:number}}}
 */
export function groupRowsBySession(rows, { masterSessionId } = {}) {
  const bySession = new Map();
  const seen = new Map(); // sessionId -> Set<userSeq>
  const stats = { badRows: 0, duplicateRows: 0, masterRows: 0 };
  const master = typeof masterSessionId === 'string' ? masterSessionId.trim() : '';
  for (const raw of Array.isArray(rows) ? rows : []) {
    const row = normalizeRow(raw);
    if (!row) {
      stats.badRows += 1;
      continue;
    }
    if (master && row.sessionId === master) {
      stats.masterRows += 1;
      continue;
    }
    let seqs = seen.get(row.sessionId);
    if (!seqs) {
      seqs = new Set();
      seen.set(row.sessionId, seqs);
      bySession.set(row.sessionId, []);
    }
    if (seqs.has(row.userSeq)) {
      stats.duplicateRows += 1;
      continue;
    }
    seqs.add(row.userSeq);
    bySession.get(row.sessionId).push(row);
  }
  const groups = [...bySession.entries()].map(([sid, list]) => ({
    sessionId: sid,
    rows: list.sort((a, b) => a.userSeq - b.userSeq),
  }));
  return { groups, stats };
}

function parseJsonText(text) {
  let raw = String(text ?? '').trim();
  const fence = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) raw = fence[1].trim();
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    const a = raw.indexOf('{');
    const b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return { ok: true, value: JSON.parse(raw.slice(a, b + 1)) };
      } catch {
        /* 落到下面的 bad-json */
      }
    }
    return { ok: false, reason: 'bad-json' };
  }
}

function parseModelOutput(output) {
  if (typeof output === 'string') return parseJsonText(output);
  if (output && typeof output === 'object') return { ok: true, value: output };
  return { ok: false, reason: 'bad-json' };
}

/**
 * 校验模型输出是否全量、连续、按序覆盖整批。
 * @returns {{ok: true, segments: Array<{seqFrom:number, seqTo:number, hint:string|null}>}
 *          | {ok: false, reason: string}}
 */
export function validateSegments(output, rows) {
  const fail = (reason) => ({ ok: false, reason });
  if (!Array.isArray(rows) || rows.length === 0) return fail('empty-rows');
  const indexBySeq = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const seq = rows[i]?.userSeq;
    if (!Number.isInteger(seq) || seq < 0) return fail('bad-row-seq');
    if (indexBySeq.has(seq)) return fail('duplicate-row-seq');
    indexBySeq.set(seq, i);
  }
  const parsed = parseModelOutput(output);
  if (!parsed.ok) return fail(parsed.reason);
  if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
    return fail('not-object');
  }
  const rawSegments = parsed.value.segments;
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) return fail('bad-segments');

  const segs = [];
  for (const s of rawSegments) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return fail('bad-segment');
    if (!Number.isInteger(s.seqFrom) || !Number.isInteger(s.seqTo)) return fail('bad-bounds');
    if (!indexBySeq.has(s.seqFrom) || !indexBySeq.has(s.seqTo)) return fail('out-of-range');
    if (s.seqFrom > s.seqTo) return fail('bad-bounds');
    const iFrom = indexBySeq.get(s.seqFrom);
    const iTo = indexBySeq.get(s.seqTo);
    if (iFrom > iTo) return fail('bad-bounds');
    segs.push({
      seqFrom: s.seqFrom,
      seqTo: s.seqTo,
      hint: normalizeHint(s.hint ?? null),
      iFrom,
      iTo,
    });
  }
  // 先查乱序（模型给的段本身不按升序），再查缺口 / 重叠 / 未到末尾。
  for (let i = 1; i < segs.length; i += 1) {
    if (segs[i].iFrom < segs[i - 1].iFrom) return fail('unordered');
  }
  for (let i = 0; i < segs.length; i += 1) {
    if (i === 0 && segs[i].iFrom !== 0) return fail('gap');
    if (i > 0) {
      if (segs[i].iFrom <= segs[i - 1].iTo) return fail('overlap');
      if (segs[i].iFrom > segs[i - 1].iTo + 1) return fail('gap');
    }
  }
  if (segs[segs.length - 1].iTo !== rows.length - 1) return fail('gap');
  return {
    ok: true,
    segments: segs.map(({ seqFrom, seqTo, hint }) => ({ seqFrom, seqTo, hint })),
  };
}

function pendingNodeFromSegment({ segment, sessionId, nowMs }) {
  return {
    id: pendingNodeId({ sessionId, seqFrom: segment.seqFrom, seqTo: segment.seqTo }),
    sessionId,
    seqFrom: segment.seqFrom,
    seqTo: segment.seqTo,
    hint: segment.hint,
    source: 'model',
    state: 'pending',
    createdAt: new Date(nowMs).toISOString(),
    notifiedAt: null,
    decidedAt: null,
  };
}

/** 整批 fallback：一条覆盖该批首行到末行 seq 的节点，hint 为 null。 */
function fallbackNode(rows, sessionId, nowMs) {
  const seqFrom = rows[0].userSeq;
  const seqTo = rows[rows.length - 1].userSeq;
  return {
    id: pendingNodeId({ sessionId, seqFrom, seqTo }),
    sessionId,
    seqFrom,
    seqTo,
    hint: null,
    source: 'fallback',
    state: 'pending',
    createdAt: new Date(nowMs).toISOString(),
    notifiedAt: null,
    decidedAt: null,
  };
}

/**
 * 处理一个会话的一批行：调一次模型并校验输出；不通过就整批 fallback。
 * callModel 形如 ({ system, user, sessionId, rows }) => 文本 | {segments}。
 * @returns {Promise<{sessionId:string, nodes:object[], fallback:boolean, reason:string|null, modelCalled:boolean}>}
 */
export async function reviewSessionBatch({ sessionId, rows, callModel, now = Date.now() } = {}) {
  if (typeof callModel !== 'function') {
    throw new TypeError('reviewSessionBatch: callModel 必须是函数');
  }
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    return { sessionId, nodes: [], fallback: false, reason: 'empty-rows', modelCalled: false };
  }
  const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const prompt = buildNodeBoundaryPrompt({ rows: list, sessionId });
  let output;
  try {
    output = await callModel({ ...prompt, sessionId, rows: list });
  } catch {
    return {
      sessionId,
      nodes: [fallbackNode(list, sessionId, nowMs)],
      fallback: true,
      reason: 'model-error',
      modelCalled: true,
    };
  }
  const checked = validateSegments(output, list);
  if (!checked.ok) {
    return {
      sessionId,
      nodes: [fallbackNode(list, sessionId, nowMs)],
      fallback: true,
      reason: checked.reason,
      modelCalled: true,
    };
  }
  return {
    sessionId,
    nodes: checked.segments.map((segment) =>
      pendingNodeFromSegment({ segment, sessionId, nowMs })
    ),
    fallback: false,
    reason: null,
    modelCalled: true,
  };
}

/**
 * 复查入口：给定行列表与模型函数，按 sessionId 分组、过滤主窗、逐组调模型，
 * 返回待节点对象（不落盘，由调用方写入 pending-nodes.json）。
 * @returns {Promise<{
 *   reason: string|null,
 *   nodes: object[],
 *   sessions: Array<{sessionId:string, rowCount:number, sentRows:number, truncatedRows:number, fallback:boolean, fallbackReason:string|null}>,
 *   modelCalls: number,
 *   fallbacks: number,
 *   skippedBadRows: number,
 *   skippedDuplicateRows: number,
 *   skippedMasterRows: number,
 *   truncatedRows: number,
 * }>}
 */
export async function reviewRows({
  rows,
  masterSessionId,
  callModel,
  now = Date.now(),
  maxRowsPerBatch = NODE_BOUNDARY_MAX_ROWS_PER_BATCH,
} = {}) {
  const empty = {
    reason: null,
    nodes: [],
    sessions: [],
    modelCalls: 0,
    fallbacks: 0,
    skippedBadRows: 0,
    skippedDuplicateRows: 0,
    skippedMasterRows: 0,
    truncatedRows: 0,
  };
  // 解析不到主窗：不收集原料、不调模型（fail-closed，避免误读主窗自己的会话）。
  const master = typeof masterSessionId === 'string' ? masterSessionId.trim() : '';
  if (!master) return { ...empty, reason: 'no-main-session' };
  if (!Number.isInteger(maxRowsPerBatch) || maxRowsPerBatch < 1) {
    throw new TypeError('reviewRows: maxRowsPerBatch 必须是 >= 1 的整数');
  }
  const hasRows = Array.isArray(rows) && rows.length > 0;
  if (hasRows && typeof callModel !== 'function') {
    throw new TypeError('reviewRows: callModel 必须是函数');
  }
  const { groups, stats } = groupRowsBySession(rows, { masterSessionId: master });
  const nodes = [];
  const sessions = [];
  let modelCalls = 0;
  let fallbacks = 0;
  let truncatedRows = 0;
  const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  for (const group of groups) {
    const sent = group.rows.slice(0, maxRowsPerBatch);
    const truncated = group.rows.length - sent.length;
    truncatedRows += truncated;
    const result = await reviewSessionBatch({
      sessionId: group.sessionId,
      rows: sent,
      callModel,
      now: nowMs,
    });
    if (result.modelCalled) modelCalls += 1;
    if (result.fallback) fallbacks += 1;
    nodes.push(...result.nodes);
    sessions.push({
      sessionId: group.sessionId,
      rowCount: group.rows.length,
      sentRows: sent.length,
      truncatedRows: truncated,
      fallback: result.fallback,
      fallbackReason: result.reason,
    });
  }
  return {
    reason: null,
    nodes,
    sessions,
    modelCalls,
    fallbacks,
    skippedBadRows: stats.badRows,
    skippedDuplicateRows: stats.duplicateRows,
    skippedMasterRows: stats.masterRows,
    truncatedRows,
  };
}
