// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { guardDangerous, guardStart } from './guard.mjs';

const todoOk = { type: 'tool', tool: 'todo', action: 'add', content: '读了行动须知，本次对照第 1 条' };
const userTurn = (events) => ({ kind: 'user', isRoot: true, events });

test('闸 0：危险动作要有这一次的宿主确认，否则拒绝', () => {
  assert.equal(guardDangerous({ name: 'bash' }, {}), null);
  assert.match(guardDangerous({ name: 'delete' }, {}), /闸 0/);
  assert.equal(
    guardDangerous({ name: 'delete' }, { ownerApproval: { action: 'delete', scope: 'this-call' } }),
    null
  );
});

test('闸 0：审批动作名与当前调用不一致时拒绝', () => {
  assert.match(
    guardDangerous({ name: 'delete' }, { ownerApproval: { action: 'send', scope: 'this-call' } }),
    /闸 0/
  );
});

test('开工闸：用户直发 + 实质动作 + 没有带标记待办 → 拦', () => {
  assert.match(guardStart({ name: 'write' }, userTurn([])), /开工闸/);
  assert.equal(guardStart({ name: 'write' }, userTurn([todoOk])), null);
  assert.equal(guardStart({ name: 'write' }, { kind: 'schedule', isRoot: true, events: [] }), null);
  assert.equal(guardStart({ name: 'read' }, userTurn([])), null);
});

test('边界·拦不住：闸 0 只认危险工具名，危险命令藏在 bash 或改名工具里就看不到', () => {
  assert.equal(guardDangerous({ name: 'bash' }, {}), null);
  assert.equal(guardDangerous({ name: 'exec' }, {}), null);
});

test('边界·会误拦：只读 bash 也受开工闸约束；待办内容带标记就算读过', () => {
  assert.match(guardStart({ name: 'bash' }, userTurn([])), /开工闸/);
  const forged = { type: 'tool', tool: 'todo', action: 'add', content: '读了行动须知（没真读）' };
  assert.equal(guardStart({ name: 'bash' }, userTurn([forged])), null);
});

test('边界·闸 0 fail-closed：审批信息读取抛错时拒绝', () => {
  const ctx = {
    get ownerApproval() {
      throw new Error('宿主审批信息异常');
    },
  };
  assert.match(guardDangerous({ name: 'delete' }, ctx), /闸 0：审批信息异常，拒绝/);
});

test('边界·流程闸 fail-open：会话事件读取抛错时放行', () => {
  const turn = {
    kind: 'user',
    isRoot: true,
    get events() {
      throw new Error('会话日志异常');
    },
  };
  assert.equal(guardStart({ name: 'write' }, turn), null);
});
