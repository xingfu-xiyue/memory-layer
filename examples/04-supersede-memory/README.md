# 04 · 记忆替代

**概念**：连续写多版时，旧版本一直是栈里的记录：`superseded` + `已完成`；只有栈顶是 `active` / `未完成`，是当前有效版本。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `appendCapsule` / `getTopCapsule`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
栈：c3 ← c2 ← c1
当前：c3｜周报改成周三发送
c1：superseded / 已完成
c2：superseded / 已完成
c3：active / 未完成
旧版本仍在栈里：是
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
