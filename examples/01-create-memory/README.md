# 01 · 创建记忆

**概念**：没有区、没有架、没有书时，直接把新的 `shelf` 写进书里就会新建区 / 架 / 书；`shelf` 第一段（区）会给出 `proximity`，新加区默认 `3`。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `emptyMemory` / `appendCapsule` / `validateMemory` 与 `reference/core/store.mjs` 的 `saveMemory` / `loadMemory`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
书：book-weekly（周报发送时间）
区/架：手/craft
手区新书 proximity：2
新区新书 proximity：3
栈顶：c1｜以后周报改成周五发
状态：active / 未完成
校验：通过
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
