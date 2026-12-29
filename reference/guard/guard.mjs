// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/guard/guard.mjs
// 直接复用 examples/minimal/guard.mjs 的纯函数判定（不复制第二份代码）。
// 闸门要真拦在宿主工具执行层，还需要宿主把判定函数挂上去；这部分不随本仓库提供。
export { guardDangerous, guardStart } from '../../examples/minimal/guard.mjs';
