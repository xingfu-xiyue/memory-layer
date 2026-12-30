# 06 · 安全写入

**概念**：写盘前先校验；坏数据不落盘；目标文件本身损坏时拒绝覆盖，原文件保持原样。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `emptyMemory` / `appendCapsule` 与 `reference/core/store.mjs` 的 `saveMemory`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
坏数据写入：拒绝（校验不通过）
失败后原文件未变：是
损坏目标保护：拒绝覆盖，原文件未变
合法写入：成功
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
