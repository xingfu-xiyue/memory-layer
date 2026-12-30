// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/nodes/pending-nodes.mjs
// 待节点队列：只读写独立的 pending-nodes.json，绝不碰 memory.json / 书 / 胶囊。
// 节点只是「候选段落边界 + 定位 hint」，不是记忆（没有 what / feel / 正文）。
//
// 状态机（同态幂等）：
//   pending  → notified | processed | ignored | stuck
//   notified → processed | ignored | stuck
//   stuck    → pending | processed | ignored
//   processed / ignored 是终态，不可再迁移。
//   requeuePendingNode 是受控恢复（notified / stuck → pending），用于 claim 回滚
//   或人工重排；终态同样拒绝。
//
// 文件不存在：load 返回空队列；文件损坏：load 抛 PendingNodesCorruptError，
// save 也拒绝覆盖（先备份/修复/移走，绝不静默清空）。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const PENDING_NODES_VERSION = 1;
export const PENDING_NODES_FILE = 'pending-nodes.json';
export const PENDING_STATES = Object.freeze([
  'pending',
  'notified',
  'processed',
  'ignored',
  'stuck',
]);
export const MAX_HINT_CHARS = 80;

/** 允许的状态迁移；同态幂等由 canTransitionState 单独放行。 */
const TRANSITIONS = Object.freeze({
  pending: Object.freeze(['notified', 'processed', 'ignored', 'stuck']),
  notified: Object.freeze(['processed', 'ignored', 'stuck']),
  stuck: Object.freeze(['pending', 'processed', 'ignored']),
  processed: Object.freeze([]),
  ignored: Object.freeze([]),
});

export class PendingNodesCorruptError extends Error {
  constructor(file, cause) {
    super(
      `待节点队列文件损坏或不是合法 pending-nodes JSON：${file}（${String(cause?.message ?? cause)}）；` +
        '原文件未改动，请先备份并检查'
    );
    this.name = 'PendingNodesCorruptError';
    this.code = 'PENDING_NODES_CORRUPT';
    this.file = file;
    this.cause = cause;
  }
}

function asIso(ms) {
  const n = Number(ms);
  return new Date(Number.isFinite(n) ? n : Date.now()).toISOString();
}

/** 空队列结构。 */
export function emptyPendingDoc() {
  return {
    v: PENDING_NODES_VERSION,
    updatedAt: '',
    lastNotifyAt: null,
    nodes: [],
  };
}

/** 定位用短摘要：压成一行、最多 MAX_HINT_CHARS 个字符；空值 → null。它不是记忆。 */
export function normalizeHint(hint) {
  if (hint == null) return null;
  const s = String(hint).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const chars = Array.from(s);
  return chars.length <= MAX_HINT_CHARS ? s : chars.slice(0, MAX_HINT_CHARS).join('');
}

/** 内容寻址 id：同 sessionId + 同区间得到同一个 id（天然幂等）。 */
export function pendingNodeId({ sessionId, seqFrom, seqTo }) {
  const digest = createHash('sha1')
    .update(`${sessionId}:${seqFrom}:${seqTo}`)
    .digest('hex')
    .slice(0, 12);
  return `pn-${digest}`;
}

function isValidStoredNode(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  if (typeof node.id !== 'string' || !node.id) return false;
  if (typeof node.sessionId !== 'string' || !node.sessionId) return false;
  if (!Number.isInteger(node.seqFrom) || !Number.isInteger(node.seqTo)) return false;
  if (node.seqFrom < 0 || node.seqTo < node.seqFrom) return false;
  return PENDING_STATES.includes(node.state);
}

function normalizeNewNode(raw, nowMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : '';
  if (!sessionId) return null;
  if (!Number.isInteger(raw.seqFrom) || !Number.isInteger(raw.seqTo)) return null;
  if (raw.seqFrom < 0 || raw.seqTo < raw.seqFrom) return null;
  if (raw.state !== undefined && !PENDING_STATES.includes(raw.state)) return null;
  const id =
    typeof raw.id === 'string' && raw.id.trim() !== ''
      ? raw.id.trim()
      : pendingNodeId({ sessionId, seqFrom: raw.seqFrom, seqTo: raw.seqTo });
  return {
    id,
    sessionId,
    seqFrom: raw.seqFrom,
    seqTo: raw.seqTo,
    hint: normalizeHint(raw.hint ?? null),
    source: raw.source === 'fallback' ? 'fallback' : 'model',
    state: raw.state ?? 'pending',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : asIso(nowMs),
    notifiedAt: typeof raw.notifiedAt === 'string' ? raw.notifiedAt : null,
    decidedAt: typeof raw.decidedAt === 'string' ? raw.decidedAt : null,
  };
}

function overlaps(a, b) {
  return (
    a.sessionId === b.sessionId &&
    Number.isInteger(a.seqFrom) &&
    Number.isInteger(a.seqTo) &&
    a.seqFrom <= b.seqTo &&
    b.seqFrom <= a.seqTo
  );
}

/**
 * 在内存队列里加入若干待节点（不写盘，调用方负责 save）。
 * 非法节点跳过（reason: invalid）；同 id 或同会话区间重叠的跳过（duplicate / overlap）。
 * @returns {{added: object[], skipped: Array<{node: object, reason: string}>}}
 */
export function addPendingNodes(doc, nodes, { now = Date.now() } = {}) {
  if (!doc || typeof doc !== 'object') throw new Error('addPendingNodes: doc 必填');
  if (!Array.isArray(doc.nodes)) doc.nodes = [];
  const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const added = [];
  const skipped = [];
  for (const raw of Array.isArray(nodes) ? nodes : []) {
    const node = normalizeNewNode(raw, nowMs);
    if (!node) {
      skipped.push({ node: raw, reason: 'invalid' });
      continue;
    }
    const dup = doc.nodes.find((e) => e && (e.id === node.id || overlaps(e, node)));
    if (dup) {
      skipped.push({ node, reason: dup.id === node.id ? 'duplicate' : 'overlap' });
      continue;
    }
    doc.nodes.push(node);
    added.push(node);
  }
  return { added, skipped };
}

/** 按 id 查一条待节点；找不到返回 null。 */
export function findPendingNode(doc, id) {
  if (!doc || !Array.isArray(doc.nodes)) return null;
  return doc.nodes.find((n) => n && n.id === id) ?? null;
}

/** 状态迁移是否允许（同态视为幂等放行）。 */
export function canTransitionState(from, to) {
  if (!PENDING_STATES.includes(from) || !PENDING_STATES.includes(to)) return false;
  if (from === to) return true;
  return TRANSITIONS[from].includes(to);
}

/**
 * 按 id 改状态（唯一的状态迁移入口）。
 * 非法状态 / 找不到 / 非法迁移都返回 {ok:false, reason}，不改动节点。
 * 进入 notified 记 notifiedAt；进入 processed/ignored 记 decidedAt（终态）；
 * 回到 pending 清 notifiedAt / decidedAt / decidedBy。
 * @returns {{ok: boolean, changed?: boolean, reason?: string, node?: object}}
 */
export function setPendingNodeState(doc, id, to, { now = Date.now(), decidedBy = null } = {}) {
  if (!PENDING_STATES.includes(to)) return { ok: false, reason: 'bad-state' };
  if (!doc || !Array.isArray(doc.nodes)) return { ok: false, reason: 'bad-doc' };
  const node = doc.nodes.find((n) => n && n.id === id);
  if (!node) return { ok: false, reason: 'not-found' };
  if (!PENDING_STATES.includes(node.state)) return { ok: false, reason: 'bad-state', node };
  if (node.state === to) return { ok: true, changed: false, node };
  if (!canTransitionState(node.state, to)) {
    return { ok: false, reason: 'illegal-transition', node };
  }
  const iso = asIso(now);
  node.state = to;
  if (to === 'notified') node.notifiedAt = iso;
  if (to === 'processed' || to === 'ignored') {
    node.decidedAt = iso;
    if (typeof decidedBy === 'string' && decidedBy) node.decidedBy = decidedBy;
  }
  if (to === 'pending') {
    node.notifiedAt = null;
    node.decidedAt = null;
    if ('decidedBy' in node) delete node.decidedBy;
  }
  return { ok: true, changed: true, node };
}

/**
 * 主窗点头 / 摇头：只接受 processed | ignored。同态幂等，终态不可逆。
 * @returns {{ok: boolean, changed?: boolean, reason?: string, node?: object}}
 */
export function markPendingNode(doc, id, state, options = {}) {
  if (state !== 'processed' && state !== 'ignored') return { ok: false, reason: 'bad-state' };
  return setPendingNodeState(doc, id, state, options);
}

/**
 * 受控恢复：把 notified / stuck 改回 pending（清 notifiedAt / decidedAt / decidedBy），
 * 用于 claim 回滚或人工重排。pending 同态幂等；processed / ignored 终态拒绝。
 * 不走 TRANSITIONS 的常规迁移（常规迁移里 notified 不能直接回 pending）。
 * @returns {{ok: boolean, changed?: boolean, reason?: string, node?: object}}
 */
export function requeuePendingNode(doc, id) {
  if (!doc || !Array.isArray(doc.nodes)) return { ok: false, reason: 'bad-doc' };
  const node = doc.nodes.find((n) => n && n.id === id);
  if (!node) return { ok: false, reason: 'not-found' };
  if (node.state === 'processed' || node.state === 'ignored') {
    return { ok: false, reason: 'terminal', node };
  }
  if (node.state === 'pending') return { ok: true, changed: false, node };
  if (node.state !== 'notified' && node.state !== 'stuck') {
    return { ok: false, reason: 'bad-state', node };
  }
  node.state = 'pending';
  node.notifiedAt = null;
  node.decidedAt = null;
  if ('decidedBy' in node) delete node.decidedBy;
  return { ok: true, changed: true, node };
}

/**
 * 读队列：文件不存在 → 空队列；坏 JSON / 结构或节点不合法 → 抛
 * PendingNodesCorruptError，绝不覆盖原文件。
 */
export function loadPendingDoc(file) {
  const full = path.resolve(String(file));
  let raw;
  try {
    raw = fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyPendingDoc();
    throw new Error(`读取待节点失败（${file}）：${error?.message ?? error}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('根节点不是对象');
    }
    if (parsed.v !== PENDING_NODES_VERSION) throw new Error(`版本不符：v=${parsed.v}`);
    if (!Array.isArray(parsed.nodes)) throw new Error('nodes 不是数组');
    for (const node of parsed.nodes) {
      if (!isValidStoredNode(node)) throw new Error('存在不合法的节点');
    }
  } catch (error) {
    throw new PendingNodesCorruptError(full, error);
  }
  return {
    v: PENDING_NODES_VERSION,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    lastNotifyAt: typeof parsed.lastNotifyAt === 'string' ? parsed.lastNotifyAt : null,
    nodes: parsed.nodes,
  };
}

function assertWritableTarget(full, file) {
  if (!fs.existsSync(full)) return;
  let raw;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (error) {
    throw new Error(
      `保存待节点失败（${file}）：读取现有文件失败（${error?.code ?? error?.message ?? error}）；本次未写入`
    );
  }
  if (raw.trim() === '') return; // 空文件视同尚未填写，可以直接写入
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `保存待节点失败（${file}）：现有文件不是合法 JSON；为避免覆盖损坏文件，本次未写入`
    );
  }
  const ok =
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    parsed.v === PENDING_NODES_VERSION &&
    Array.isArray(parsed.nodes) &&
    parsed.nodes.every(isValidStoredNode);
  if (!ok) {
    throw new Error(
      `保存待节点失败（${file}）：现有文件校验不通过；为避免覆盖旧数据，本次未写入`
    );
  }
}

/**
 * 原子写队列（临时文件 + rename）。写前校验待写对象与现有目标文件；
 * 写出的内容必须能 JSON 解析回。返回写入的绝对路径。
 */
export function savePendingDoc(file, doc, { now = Date.now() } = {}) {
  if (!doc || typeof doc !== 'object') throw new Error('savePendingDoc: doc 必填');
  if (!Array.isArray(doc.nodes) || !doc.nodes.every(isValidStoredNode)) {
    throw new Error('savePendingDoc: doc.nodes 含不合法节点；本次未写入');
  }
  const out = { ...doc, v: PENDING_NODES_VERSION, updatedAt: asIso(now) };
  const serialized = JSON.stringify(out, null, 2) + '\n';
  try {
    JSON.parse(serialized);
  } catch {
    throw new Error('保存待节点失败：序列化结果不是合法 JSON；本次未写入');
  }
  const full = path.resolve(String(file));
  assertWritableTarget(full, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, serialized, 'utf8');
    fs.renameSync(tmp, full);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* 临时文件可能已不存在 */
    }
    throw error;
  }
  doc.updatedAt = out.updatedAt;
  return full;
}
