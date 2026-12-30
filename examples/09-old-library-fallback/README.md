# 09 · 旧图书馆兜底

**概念**：`oldFallback` 开启时新旧同查，合并顺序新条在前、旧条在后，旧条块前附提示文本；去重保守——旧条精确等于新条，或旧条是较短一方且旧条是新条前缀，才丢旧；旧条上限默认 `2`，`0` 表示不附旧条并短路；旧馆加载失败或超时只记 `failure`，不影响新条。

**对应代码**：`index.mjs`，调用 `reference/index/old-library.mjs` 的 `mergeOldLibrary` / `recallWithOldFallback`（以及 `OLD_LIBRARY_NOTE`）。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
新条：3 条
旧条：7 条 → 去重丢弃 3 条、上限截掉 2 条、保留 2 条
旧条前提示：有
合并文本（新在前、旧在后）：
周报改成周四发送
晚上十点前睡
客厅的灯换成暖光

来自旧图书馆，较早，可能与上文重复或已过时，冲突时以上文为准
周报改成周四发送，记得抄送老板
晚上十点前睡吧
上限 0：附旧条 0 条，只留新条：是
oldFallback=false：调用旧馆加载器 0 次，只留新条 1 条
旧馆加载失败：新条 1 条，旧条 0 条，failure=旧馆文件损坏
旧馆加载超时：新条 1 条，failure=timeout
```

## 对应测试

`reference/index/old-library.test.mjs` 覆盖新在前旧在后、提示文本、精确去重、前缀去重、非前缀不丢、上限与 `0` 短路、加载失败 / 超时不影响新条；`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
