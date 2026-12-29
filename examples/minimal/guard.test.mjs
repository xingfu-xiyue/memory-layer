// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { guardDangerous, guardStart } from './guard.mjs';

const todoOk = { type: 'tool', tool: 'todo', action: 'add', content: '读了行动须知，本次对照第 1 条' };
const userTurn = (events) => ({ kind: 'user', isRoot: true, events });

// 闸 0 正反例
assert.equal(guardDangerous({ name: 'bash' }, {}), null);
assert.match(guardDangerous({ name: 'delete' }, {}), /闸 0/);
assert.equal(guardDangerous({ name: 'delete' }, { ownerApproval: { action: 'delete', scope: 'this-call' } }), null);

// 开工闸 正反例
assert.match(guardStart({ name: 'write' }, userTurn([])), /开工闸/);
assert.equal(guardStart({ name: 'write' }, userTurn([todoOk])), null);
assert.equal(guardStart({ name: 'write' }, { kind: 'schedule', isRoot: true, events: [] }), null);
assert.equal(guardStart({ name: 'read' }, userTurn([])), null);

console.log('guard.test: 7/7 通过');
