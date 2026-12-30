# 05 · 记忆失效

**概念**：原文被删后，把指回它的旧钩子标成 `invalidated`（或 `stale`），并确认它不再被召回；记录仍留在栈里，不假装没发生过。若作废的是当前栈顶，先写一版承接或删掉整本书——栈顶必须是 `active`。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `validateMemory` 与 `reference/recall/recall.mjs` 的 `recall`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
c1：invalidated｜（原文已删除）
c2（栈顶）：active
校验：通过
查询「周五」：0 条
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
