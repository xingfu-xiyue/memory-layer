# 02 · 更新记忆

**概念**：更新一条记忆 = 在同一本书里再写一颗新胶囊，它会压到栈顶；旧顶写进栈里并标成 `superseded` / `已完成`，不会丢。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `appendCapsule`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
第一次：c1｜superseded
更新后栈：c2 ← c1｜top = c2
旧顶 c1：superseded / 已完成
新顶 c2：active / 未完成
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
