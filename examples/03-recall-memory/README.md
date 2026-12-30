# 03 · 召回记忆

**概念**：召回只读每本书的当前栈顶，所以回答的是最新一版；被取代的旧版本即使词能匹配，也不会被召回。

**对应代码**：`index.mjs`，调用 `reference/recall/recall.mjs` 的 `recall`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
查询「周报 周四」：1 条
命中：周报发送时间（book-weekly）｜c2｜周报改成周四发送
查询「周五」：0 条（旧版本 c1 不在召回里）
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
