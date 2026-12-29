// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// 最小闸门示例（纯函数，不依赖任何宿主）。
// 正反例测试见 guard.test.mjs。
const SUBSTANTIVE = new Set(['bash', 'write', 'edit', 'present', 'image_generate']);
const DANGEROUS = new Set(['delete', 'send', 'pay', 'chmod', 'deploy', 'publish']);

// 闸 0：危险动作审批 —— fail-closed（信息不全、异常时也拒绝）
// 注意：ctx.ownerApproval 必须由宿主从主人消息/审批记录里生成，不能由模型自己填；
// 这里只演示判定函数本身。
export function guardDangerous(call, ctx = {}) {
  if (!DANGEROUS.has(call?.name)) return null;
  try {
    const ok = ctx?.ownerApproval?.action === call.name && ctx.ownerApproval?.scope === 'this-call';
    return ok ? null : `闸 0：危险动作「${call.name}」需要主人明确确认`;
  } catch {
    return '闸 0：审批信息异常，拒绝';
  }
}

// 开工闸：流程闸 —— fail-open（宿主信息不全时不拦，免得把工具全锁死）
export function guardStart(call, turn, cfg = {}) {
  try {
    if (!SUBSTANTIVE.has(call?.name)) return null;
    if (turn?.kind !== 'user') return null;
    if (turn?.isRoot === false) return null;
    const events = Array.isArray(turn?.events) ? turn.events : null;
    if (!events) return null;
    const marker = cfg.marker || '读了行动须知';
    const hasTodo = events.some(
      (e) => e.type === 'tool' && e.tool === 'todo' && e.action === 'add' &&
        String(e.content || '').includes(marker)
    );
    return hasTodo ? null : '开工闸：本轮还没立待办（先 todo add，正文带「读了行动须知」）';
  } catch {
    return null;
  }
}
