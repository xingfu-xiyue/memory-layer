# 13 · 待节点与唤醒

**概念**：记忆复查只扫描非主窗会话的新行；按 `sessionId` 分组后让模型找对话分界 / 转变点，模型输出只是分段边界 + 定位 `hint`，不是记忆；校验不通过整批 fallback；节点只写独立的 `pending-nodes.json`（绝不碰正式记忆 / 书 / 胶囊）；定时 tick 扫到新待节点时先原子 claim 再经 `memory-review` 通道唤醒，冷却期内不重复唤醒。

**对应代码**：`index.mjs`，调用 `reference/nodes/node-review.mjs` 的 `reviewRows`、`reference/nodes/pending-nodes.mjs` 的 `emptyPendingDoc` / `addPendingNodes` / `savePendingDoc` / `loadPendingDoc` 与 `reference/nodes/review-runtime.mjs` 的 `createReviewRuntime`；模型是本地假函数，不联网。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
待节点生成：2 条（pending）
主窗行过滤：2 条
队列初始状态：pending 2
首次 tick：唤醒 1 次（source=memory-review，2 条）
冷却期内再 tick：唤醒 0 次（cooldown）
队列状态：notified 2｜pending 0
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对；节点逻辑的单元测试在 `reference/nodes/*.test.mjs`（`node --test reference/nodes/*.test.mjs`）。
